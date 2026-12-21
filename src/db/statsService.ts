import { eq, inArray, sql } from 'drizzle-orm';

import type { OwnedRow } from '../lib/binder/ownedList';
import type { Db } from './client';
import { cardPrices, cards, pages, sets, slots } from './schema';
import { chunk } from './variantSources';

/** Stays under SQLite's bound-parameter limit. */
const READ_CHUNK_SIZE = 500;

export interface OwnedListData {
  rows: OwnedRow[];
  /** Unique card ids of the rows: what the screen's price runner refreshes. */
  priceTargets: string[];
}

/**
 * One row per filled pocket of a collection binder (stacked badge-only variants are not
 * pockets). Reads SQLite only, including stored prices; the screen's price runner makes the
 * requests (D46).
 */
export async function loadOwnedList(db: Db, binderId: string): Promise<OwnedListData> {
  const pocketRows = await db
    .select({
      // Aliased: slots.id and cards.id are both `id`, which the node:sqlite test shim collapses.
      slotId: sql<string>`${slots.id}`.as('slot_id'),
      cardId: sql<string>`${cards.id}`.as('card_id'),
      variant: slots.variant,
      name: cards.name,
      number: cards.number,
      setId: cards.setId,
      dexIds: cards.nationalPokedexNumbers,
    })
    .from(slots)
    .innerJoin(pages, eq(slots.pageId, pages.id))
    .innerJoin(cards, eq(slots.cardId, cards.id))
    .where(eq(pages.binderId, binderId));
  if (pocketRows.length === 0) return { rows: [], priceTargets: [] };

  // Set names are read separately: the node:sqlite test shim collapses duplicate `name` columns in a join.
  const setIds = [...new Set(pocketRows.map((r) => r.setId))];
  const setRows = await db
    .select({ id: sets.id, name: sets.name, releaseDate: sets.releaseDate })
    .from(sets)
    .where(inArray(sets.id, setIds));
  const setById = new Map(setRows.map((s) => [s.id, s]));

  const priceTargets = [...new Set(pocketRows.map((r) => r.cardId))];
  const priceByCardVariant = new Map<string, { usd: number; fetchedAt: Date }>();
  for (const ids of chunk(priceTargets, READ_CHUNK_SIZE)) {
    const priceRows = await db.select().from(cardPrices).where(inArray(cardPrices.cardId, ids));
    for (const p of priceRows) {
      priceByCardVariant.set(`${p.cardId}\u0000${p.variant}`, { usd: p.marketUsd, fetchedAt: p.fetchedAt });
    }
  }

  const rows = pocketRows.map((r) => {
    const variant = r.variant ?? 'normal';
    const price = priceByCardVariant.get(`${r.cardId}\u0000${variant}`);
    return {
      slotId: r.slotId,
      cardId: r.cardId,
      variant,
      name: r.name,
      number: r.number,
      setId: r.setId,
      setName: setById.get(r.setId)?.name ?? r.setId,
      releaseDate: setById.get(r.setId)?.releaseDate ?? '',
      dexNumber: r.dexIds.length > 0 ? Math.min(...r.dexIds) : null,
      priceUsd: price?.usd ?? null,
      priceFetchedAt: price?.fetchedAt ?? null,
    };
  });
  return { rows, priceTargets };
}
