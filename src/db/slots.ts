import { eq } from 'drizzle-orm';

import type { Tx } from './appendPages';
import type { Db } from './client';
import { markOwnedSync } from './collectionService';
import { binders, pages, slots } from './schema';
import type { SlotRow } from './schema';

/** Marks the binder owning a page as modified. Call inside the write's own transaction. */
function touchBinderOfPageSync(tx: Tx, pageId: string): void {
  const [page] = tx.select({ binderId: pages.binderId }).from(pages).where(eq(pages.id, pageId)).all();
  if (!page) return;
  tx.update(binders).set({ updatedAt: new Date() }).where(eq(binders.id, page.binderId)).run();
}

/** Empties a pocket and bumps the binder's last-modified time in the same transaction. */
export async function clearSlot(db: Db, slotId: string): Promise<void> {
  // Sync callback: expo-sqlite commits as soon as it returns, so nothing inside may await.
  db.transaction((tx) => {
    const [slot] = tx.select({ pageId: slots.pageId }).from(slots).where(eq(slots.id, slotId)).all();
    if (!slot) return;
    tx.update(slots)
      .set({ cardId: null, variant: null, condition: null })
      .where(eq(slots.id, slotId))
      .run();
    touchBinderOfPageSync(tx, slot.pageId);
  });
}

/**
 * Swap the contents of two pockets (drag & drop onto an occupied slot).
 * Synchronous transaction: an async callback is not atomic on expo-sqlite.
 */
export function swapSlotContents(db: Db, a: SlotRow, b: SlotRow): void {
  const contents = ({ cardId, variant, condition }: SlotRow) => ({
    cardId,
    variant,
    condition,
  });
  db.transaction((tx) => {
    tx.update(slots).set(contents(b)).where(eq(slots.id, a.id)).run();
    tx.update(slots).set(contents(a)).where(eq(slots.id, b.id)).run();
    touchBinderOfPageSync(tx, a.pageId);
    if (b.pageId !== a.pageId) touchBinderOfPageSync(tx, b.pageId);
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
      .set({ cardId: null, variant: null, condition: null })
      .where(eq(slots.id, source.id))
      .run();
    markOwnedSync(tx, [{ cardId, variant, spares: false }]);
    touchBinderOfPageSync(tx, source.pageId);
  });
}
