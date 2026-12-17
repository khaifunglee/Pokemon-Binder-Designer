import { eq, sql } from 'drizzle-orm';

import { restoredCardIds } from '../lib/backup/missing';
import type { RestoreData } from '../lib/backup/validate';
import { mergeVariants } from '../lib/tcgdex/variants';
import type { Db } from './client';
import { appSettings, binders, cards, collection, pages, slots } from './schema';
import { chunk, loadVariantSources } from './variantSources';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/**
 * Every write of a restore. Lives apart from backupService so tests can run it against a
 * node:sqlite database (backupService imports the global expo db). Sync .all()/.run() only:
 * the caller's transaction commits as soon as its callback returns, so nothing here may await.
 */
export function applyRestoreWrites(tx: Tx, data: RestoreData): void {
  // Every card whose manual or in-use variants change, before and after.
  const affected = restoredCardIds(data);
  const currentManual = tx
    .select({ id: cards.id })
    .from(cards)
    .where(sql`${cards.manualVariants} != '[]'`)
    .all();
  for (const row of currentManual) affected.add(row.id);
  for (const row of tx.selectDistinct({ id: collection.cardId }).from(collection).all()) {
    affected.add(row.id);
  }
  for (const row of tx.selectDistinct({ id: slots.cardId }).from(slots).all()) {
    if (row.id != null) affected.add(row.id);
  }

  // Children first, so foreign keys hold at every step.
  tx.delete(slots).run();
  tx.delete(pages).run();
  tx.delete(binders).run();
  tx.delete(collection).run();
  tx.update(cards)
    .set({ manualVariants: [] })
    .where(sql`${cards.manualVariants} != '[]'`)
    .run();
  // The file's colour fixes replace this device's, so a fix absent from the file is cleared.
  tx.update(cards)
    .set({ colourOverride: null })
    .where(sql`${cards.colourOverride} IS NOT NULL`)
    .run();

  // Parents before children. Every batch stays under SQLite's conservative 999
  // bound-variable limit: binders have 11 columns (90 rows = 990), slots 8 (100 rows = 800).
  for (const batch of chunk(data.binders, 90)) tx.insert(binders).values(batch).run();
  for (const batch of chunk(data.pages)) tx.insert(pages).values(batch).run();
  for (const batch of chunk(data.slots)) tx.insert(slots).values(batch).run();
  for (const batch of chunk(data.collection)) tx.insert(collection).values(batch).run();
  for (const { cardId, group } of data.colourOverrides) {
    tx.update(cards).set({ colourOverride: group }).where(eq(cards.id, cardId)).run();
  }
  for (const { cardId, variants } of data.manualVariants) {
    tx.update(cards).set({ manualVariants: variants }).where(eq(cards.id, cardId)).run();
  }

  // Same rule as the catalogue sync: variants are always the merge of their sources.
  const stored = loadVariantSources(tx, [...affected]);
  for (const [cardId, sources] of stored) {
    const variants = mergeVariants({
      flags: sources.flags,
      prices: sources.prices,
      manual: sources.manual,
      inUse: sources.inUse,
    });
    if (JSON.stringify(variants) === JSON.stringify(sources.variants)) continue;
    tx.update(cards).set({ variants }).where(eq(cards.id, cardId)).run();
  }

  for (const setting of data.settings) {
    tx.insert(appSettings)
      .values(setting)
      .onConflictDoUpdate({ target: appSettings.key, set: { value: sql`excluded.value` } })
      .run();
  }
}
