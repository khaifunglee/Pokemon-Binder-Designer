import { and, eq } from 'drizzle-orm';

import { MAX_COPIES } from '../lib/binder/limits';
import { planOwnedAdds } from '../lib/ownedQuantity';
import type { Db } from './client';
import { collection } from './schema';

/**
 * `collection` is the source of truth for "what I own", independent of
 * binder placement. Zero-quantity rows are deleted, so row existence
 * means owned.
 */

export async function toggleOwned(
  db: Db,
  cardId: string,
  variant: string,
): Promise<boolean> {
  const [existing] = await db
    .select({ quantity: collection.quantityOwned })
    .from(collection)
    .where(and(eq(collection.cardId, cardId), eq(collection.variant, variant)));

  if (existing) {
    await db
      .delete(collection)
      .where(and(eq(collection.cardId, cardId), eq(collection.variant, variant)));
    return false;
  }
  await db.insert(collection).values({ cardId, variant, quantityOwned: 1 });
  return true;
}

export async function adjustOwnedQuantity(
  db: Db,
  cardId: string,
  variant: string,
  delta: number,
): Promise<void> {
  const [existing] = await db
    .select({ quantity: collection.quantityOwned })
    .from(collection)
    .where(and(eq(collection.cardId, cardId), eq(collection.variant, variant)));

  const next = Math.min((existing?.quantity ?? 0) + delta, MAX_COPIES);
  if (next <= 0) {
    await db
      .delete(collection)
      .where(and(eq(collection.cardId, cardId), eq(collection.variant, variant)));
    return;
  }
  if (existing) {
    await db
      .update(collection)
      .set({ quantityOwned: next })
      .where(and(eq(collection.cardId, cardId), eq(collection.variant, variant)));
  } else {
    await db.insert(collection).values({ cardId, variant, quantityOwned: next });
  }
}

/**
 * Bulk add (CSV import): adds quantities, never decreases, capped at
 * MAX_COPIES. Returns how many card+variant rows hit the cap. The read and
 * the writes share one synchronous transaction (drizzle's expo-sqlite
 * transactions do not await), so no other write can land in between.
 */
export async function addOwned(
  db: Db,
  entries: { cardId: string; variant: string; quantity: number }[],
): Promise<{ cappedCount: number }> {
  return db.transaction((tx) => {
    const existing = new Map<string, number>();
    for (const e of entries) {
      const [row] = tx
        .select({ quantity: collection.quantityOwned })
        .from(collection)
        .where(and(eq(collection.cardId, e.cardId), eq(collection.variant, e.variant)))
        .all();
      if (row) existing.set(`${e.cardId}::${e.variant}`, row.quantity);
    }

    const plan = planOwnedAdds(existing, entries);
    for (const row of plan.rows) {
      tx.insert(collection)
        .values(row)
        .onConflictDoUpdate({
          target: [collection.cardId, collection.variant],
          set: { quantityOwned: row.quantityOwned },
        })
        .run();
    }
    return { cappedCount: plan.cappedCount };
  });
}
