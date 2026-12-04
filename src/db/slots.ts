import { eq } from 'drizzle-orm';

import type { Db } from './client';
import { markOwnedSync } from './collectionService';
import { slots } from './schema';
import type { SlotRow } from './schema';

export interface SlotPlacement {
  cardId: string;
  variant: string;
  quantity?: number;
  condition?: string | null;
}

export async function placeCard(
  db: Db,
  slotId: string,
  placement: SlotPlacement,
): Promise<void> {
  await db
    .update(slots)
    .set({
      cardId: placement.cardId,
      variant: placement.variant,
      quantity: placement.quantity ?? 1,
      condition: placement.condition ?? null,
    })
    .where(eq(slots.id, slotId));
}

export async function clearSlot(db: Db, slotId: string): Promise<void> {
  await db
    .update(slots)
    .set({
      cardId: null,
      variant: null,
      quantity: 1,
      condition: null,
    })
    .where(eq(slots.id, slotId));
}

/**
 * Swap the contents of two pockets (drag & drop onto an occupied slot).
 * Synchronous transaction: an async callback is not atomic on expo-sqlite.
 */
export function swapSlotContents(db: Db, a: SlotRow, b: SlotRow): void {
  const contents = ({ cardId, variant, quantity, condition }: SlotRow) => ({
    cardId,
    variant,
    quantity,
    condition,
  });
  db.transaction((tx) => {
    tx.update(slots).set(contents(b)).where(eq(slots.id, a.id)).run();
    tx.update(slots).set(contents(a)).where(eq(slots.id, b.id)).run();
  });
}

/**
 * Drag-merge (stacking on): the source pocket empties into a pocket holding
 * another variant of the same card. The target keeps its variant and the
 * source variant shows as its badge, so it is marked owned whatever the
 * "placing marks owned" setting says; otherwise it would vanish.
 */
export function mergeSlotVariant(db: Db, source: SlotRow): void {
  const { cardId, variant } = source;
  if (cardId === null || variant === null) return;
  db.transaction((tx) => {
    tx.update(slots)
      .set({ cardId: null, variant: null, quantity: 1, condition: null })
      .where(eq(slots.id, source.id))
      .run();
    markOwnedSync(tx, [{ cardId, variant, spares: false }]);
  });
}
