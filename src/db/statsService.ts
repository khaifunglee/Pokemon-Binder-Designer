import { eq, inArray, sql } from 'drizzle-orm';

import type { OwnedRow } from '../lib/binder/ownedList';
import type { Db } from './client';
import { cards, pages, sets, slots } from './schema';

/**
 * One row per filled pocket of a collection binder (stacked badge-only variants are not
 * pockets). Reads SQLite only: collection binders make no price requests.
 */
export async function loadOwnedList(db: Db, binderId: string): Promise<OwnedRow[]> {
  const pocketRows = await db
    .select({
      // Aliased: slots.id and cards.id are both `id`, which the node:sqlite test shim collapses.
      slotId: sql<string>`${slots.id}`.as('slot_id'),
      cardId: sql<string>`${cards.id}`.as('card_id'),
      variant: slots.variant,
      name: cards.name,
      number: cards.number,
      setId: cards.setId,
    })
    .from(slots)
    .innerJoin(pages, eq(slots.pageId, pages.id))
    .innerJoin(cards, eq(slots.cardId, cards.id))
    .where(eq(pages.binderId, binderId));
  if (pocketRows.length === 0) return [];

  // Set names are read separately: the node:sqlite test shim collapses duplicate `name` columns in a join.
  const setIds = [...new Set(pocketRows.map((r) => r.setId))];
  const setRows = await db
    .select({ id: sets.id, name: sets.name, releaseDate: sets.releaseDate })
    .from(sets)
    .where(inArray(sets.id, setIds));
  const setById = new Map(setRows.map((s) => [s.id, s]));

  return pocketRows.map((r) => ({
    slotId: r.slotId,
    cardId: r.cardId,
    variant: r.variant ?? 'normal',
    name: r.name,
    number: r.number,
    setId: r.setId,
    setName: setById.get(r.setId)?.name ?? r.setId,
    releaseDate: setById.get(r.setId)?.releaseDate ?? '',
  }));
}
