import { inArray } from 'drizzle-orm';

import type { Db } from './client';
import { cards, sets } from './schema';
import type { CardRow } from './schema';

// Chunked so a large Pokédex binder never exceeds SQLite's bound-parameter limit.
const ID_CHUNK = 400;

/** Card rows for display on the setup screens, plus each card's set release date for ordering. */
export async function loadCardsWithSets(
  db: Db,
  cardIds: readonly string[],
): Promise<{
  cards: Map<string, CardRow>;
  sets: Map<string, { name: string; releaseDate: string }>;
}> {
  const cardsById = new Map<string, CardRow>();
  for (let start = 0; start < cardIds.length; start += ID_CHUNK) {
    const rows = await db
      .select()
      .from(cards)
      .where(inArray(cards.id, cardIds.slice(start, start + ID_CHUNK)));
    for (const row of rows) cardsById.set(row.id, row);
  }
  const setIds = [...new Set([...cardsById.values()].map((card) => card.setId))];
  const setsById = new Map<string, { name: string; releaseDate: string }>();
  for (let start = 0; start < setIds.length; start += ID_CHUNK) {
    const rows = await db
      .select({ id: sets.id, name: sets.name, releaseDate: sets.releaseDate })
      .from(sets)
      .where(inArray(sets.id, setIds.slice(start, start + ID_CHUNK)));
    for (const row of rows) setsById.set(row.id, { name: row.name, releaseDate: row.releaseDate });
  }
  return { cards: cardsById, sets: setsById };
}
