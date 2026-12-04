import { eq, max } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';

import { layoutSpec } from '../lib/binder/layout';
import { buildPages } from '../lib/binder/provision';
import type { Db } from './client';
import { binders, pages, slots } from './schema';

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/**
 * Add enough pages at the end of a binder to hold `slotCount` more pockets,
 * inside the caller's synchronous transaction. Returns the new slot ids in
 * ordinal order.
 */
export function appendPagesForSlotsSync(tx: Tx, binderId: string, slotCount: number): string[] {
  const [binder] = tx
    .select({ layout: binders.layout })
    .from(binders)
    .where(eq(binders.id, binderId))
    .all();
  if (!binder) throw new Error(`binder ${binderId} not found`);
  const [{ maxIndex }] = tx
    .select({ maxIndex: max(pages.pageIndex) })
    .from(pages)
    .where(eq(pages.binderId, binderId))
    .all();
  const pageCount = Math.ceil(slotCount / layoutSpec(binder.layout).slotsPerPage);
  const built = buildPages(binder.layout, binderId, (maxIndex ?? -1) + 1, pageCount, randomUUID);
  tx.insert(pages).values(built.pages).run();
  // One page of slots per insert keeps the bound-parameter count small.
  for (const page of built.pages) {
    tx.insert(slots)
      .values(built.slots.filter((s) => s.pageId === page.id))
      .run();
  }
  return built.slots.map((s) => s.id);
}
