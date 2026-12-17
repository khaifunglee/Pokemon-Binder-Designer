import { and, asc, eq, isNotNull, sql } from 'drizzle-orm';

import { movedPageOrder } from '../lib/binder/pageOps';
import { UserFacingError } from '../lib/userFacingError';
import { assertCollectionBinder } from './binderGuards';
import type { Db } from './client';
import { binders, pages, slots } from './schema';
import type { Tx } from './appendPages';

/** Number of filled pockets on a page. */
export function pageCardCount(db: Db, pageId: string): number {
  const [row] = db
    .select({ count: sql<number>`count(*)` })
    .from(slots)
    .where(and(eq(slots.pageId, pageId), isNotNull(slots.cardId)))
    .all();
  return Number(row?.count ?? 0);
}

function readCollectionPagesSync(tx: Tx, binderId: string): { id: string }[] {
  const [binder] = tx.select().from(binders).where(eq(binders.id, binderId)).all();
  if (!binder) throw new Error(`binder ${binderId} not found`);
  assertCollectionBinder(binder);
  return tx.select({ id: pages.id }).from(pages).where(eq(pages.binderId, binderId)).orderBy(asc(pages.pageIndex)).all();
}

/**
 * Gives `orderedPageIds` the indexes 0..n-1. Two phases because (binder_id, page_index)
 * is unique: parking every page on a negative index first means no write ever lands on
 * an index another page still holds.
 */
function renumberSync(tx: Tx, orderedPageIds: string[]): void {
  orderedPageIds.forEach((id, index) => {
    tx.update(pages).set({ pageIndex: -(index + 1) }).where(eq(pages.id, id)).run();
  });
  orderedPageIds.forEach((id, index) => {
    tx.update(pages).set({ pageIndex: index }).where(eq(pages.id, id)).run();
  });
}

/**
 * Deletes a page; its pockets go with it through the FK cascade. The cards stay in
 * `collection`, which this never touches.
 */
export function deletePage(db: Db, binderId: string, pageId: string): void {
  db.transaction((tx) => {
    const current = readCollectionPagesSync(tx, binderId);
    if (!current.some((p) => p.id === pageId)) throw new Error(`page ${pageId} not found in binder`);
    if (current.length <= 1) throw new UserFacingError('A binder needs at least one page.');

    tx.delete(pages).where(eq(pages.id, pageId)).run();
    renumberSync(
      tx,
      current.filter((p) => p.id !== pageId).map((p) => p.id),
    );
    tx.update(binders).set({ updatedAt: new Date() }).where(eq(binders.id, binderId)).run();
  });
}

/** Moves a page (with its pockets) from one 0-based position to another. */
export function movePage(db: Db, binderId: string, fromIndex: number, toIndex: number): void {
  db.transaction((tx) => {
    const current = readCollectionPagesSync(tx, binderId);
    const reordered = movedPageOrder(current, fromIndex, toIndex);
    renumberSync(
      tx,
      reordered.map((p) => p.id),
    );
    tx.update(binders).set({ updatedAt: new Date() }).where(eq(binders.id, binderId)).run();
  });
}
