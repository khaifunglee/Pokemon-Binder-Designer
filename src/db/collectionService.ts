import { and, eq, sql } from 'drizzle-orm';

import type { Db } from './client';
import { collection } from './schema';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/**
 * Writes a checklist row's final state: null = not owned (deletes the row, so
 * spares go too), otherwise owned with the given spares flag. One statement
 * and no read, so the checklist can write once per tap burst instead of once
 * per tap. `collection` is the source of truth for "what I own", independent
 * of binder placement; a row existing means owned.
 *
 * Last write wins on purpose: the state is absolute, so it overrides any
 * change made to the row elsewhere during the tap burst. Nothing else writes
 * `collection` while the checklist is on screen.
 */
export async function setOwnedState(
  db: Db,
  cardId: string,
  variant: string,
  state: { spares: boolean } | null,
): Promise<void> {
  if (state === null) {
    await db
      .delete(collection)
      .where(and(eq(collection.cardId, cardId), eq(collection.variant, variant)));
    return;
  }
  await db
    .insert(collection)
    .values({ cardId, variant, hasSpares: state.spares })
    .onConflictDoUpdate({
      target: [collection.cardId, collection.variant],
      set: { hasSpares: state.spares },
    });
}

/**
 * Marks cards owned inside the caller's transaction (placement, import). A
 * true `spares` sets the flag; a false one never clears it. The OR lives in
 * the upsert itself so no read is needed and it can't race another write.
 */
export function markOwnedSync(
  tx: Tx,
  entries: readonly { cardId: string; variant: string; spares: boolean }[],
): void {
  for (const entry of entries) {
    tx.insert(collection)
      .values({ cardId: entry.cardId, variant: entry.variant, hasSpares: entry.spares })
      .onConflictDoUpdate({
        target: [collection.cardId, collection.variant],
        set: { hasSpares: sql`max(${collection.hasSpares}, excluded.has_spares)` },
      })
      .run();
  }
}
