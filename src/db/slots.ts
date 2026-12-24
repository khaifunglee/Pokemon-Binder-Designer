import { eq } from 'drizzle-orm';

import { UserFacingError } from '../lib/userFacingError';
import type { Tx } from './appendPages';
import type { Db } from './client';
import { assertCollectionBinder } from './binderGuards';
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

const POCKET_CHANGED_MESSAGE = 'This binder changed. Pick the card again.';

/**
 * A drag holds the pocket as it looked at pick-up, but a sort, import or page delete can
 * land before the drop. Returns the stored row, or throws (rolling the move back) if that
 * pocket is gone or now holds something else.
 */
function readUnchangedPocketSync(tx: Tx, expected: SlotRow): SlotRow {
  const [stored] = tx.select().from(slots).where(eq(slots.id, expected.id)).all();
  if (!stored || stored.cardId !== expected.cardId || stored.variant !== expected.variant) {
    throw new UserFacingError(POCKET_CHANGED_MESSAGE);
  }
  const [binder] = tx
    .select({ kind: binders.kind })
    .from(pages)
    .innerJoin(binders, eq(pages.binderId, binders.id))
    .where(eq(pages.id, stored.pageId))
    .all();
  if (!binder) throw new UserFacingError(POCKET_CHANGED_MESSAGE);
  assertCollectionBinder(binder);
  return stored;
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
    const storedA = readUnchangedPocketSync(tx, a);
    const storedB = readUnchangedPocketSync(tx, b);
    tx.update(slots).set(contents(storedB)).where(eq(slots.id, storedA.id)).run();
    tx.update(slots).set(contents(storedA)).where(eq(slots.id, storedB.id)).run();
    touchBinderOfPageSync(tx, storedA.pageId);
    if (storedB.pageId !== storedA.pageId) touchBinderOfPageSync(tx, storedB.pageId);
  });
}

/**
 * Drag-merge (stacking on): the source pocket empties into a pocket holding
 * another variant of the same card. The target keeps its variant and the
 * source variant shows as its badge, so it is marked owned whatever the
 * "placing marks owned" setting says; otherwise it would vanish.
 * The target is checked too: emptying into a pocket that changed would lose the card.
 */
export function mergeSlotVariant(db: Db, source: SlotRow, target: SlotRow): void {
  const { cardId, variant } = source;
  if (cardId === null || variant === null) return;
  db.transaction((tx) => {
    const storedSource = readUnchangedPocketSync(tx, source);
    readUnchangedPocketSync(tx, target);
    tx.update(slots)
      .set({ cardId: null, variant: null, condition: null })
      .where(eq(slots.id, storedSource.id))
      .run();
    markOwnedSync(tx, [{ cardId, variant, spares: false }]);
    touchBinderOfPageSync(tx, storedSource.pageId);
  });
}
