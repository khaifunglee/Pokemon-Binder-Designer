import { and, eq, sql } from 'drizzle-orm';

import type { Db } from './client';
import { collection } from './schema';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/**
 * `collection` is the source of truth for "what I own", independent of
 * binder placement. Un-owning deletes the row, so row existence means owned.
 */

export async function toggleOwned(
  db: Db,
  cardId: string,
  variant: string,
): Promise<boolean> {
  const [existing] = await db
    .select({ cardId: collection.cardId })
    .from(collection)
    .where(and(eq(collection.cardId, cardId), eq(collection.variant, variant)));

  if (existing) {
    await db
      .delete(collection)
      .where(and(eq(collection.cardId, cardId), eq(collection.variant, variant)));
    return false;
  }
  await db.insert(collection).values({ cardId, variant, hasSpares: false });
  return true;
}

/**
 * Writes a checklist row's final state: null = not owned (deletes the row, so
 * spares go too), otherwise owned with the given spares flag. One statement
 * and no read, so the checklist can write once per tap burst instead of once
 * per tap.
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

export async function setSpares(
  db: Db,
  cardId: string,
  variant: string,
  spares: boolean,
): Promise<void> {
  // UPDATE matches nothing when the row is missing, which is the no-op we want.
  await db
    .update(collection)
    .set({ hasSpares: spares })
    .where(and(eq(collection.cardId, cardId), eq(collection.variant, variant)));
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
