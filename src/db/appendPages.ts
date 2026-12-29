import { count, eq, max } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';

import { layoutSpec } from '../lib/binder/layout';
import { buildPages } from '../lib/binder/provision';
import { growthFitsBackup } from '../lib/import/limits';
import { UserFacingError } from '../lib/userFacingError';
import type { Db } from './client';
import { binders, pages, slots } from './schema';

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

const NO_ROOM_MESSAGE = "Your binders would be too big to back up, so no pages were added.";

/**
 * Throws a UserFacingError when growing by `pagesToAdd` would break the backup limits.
 * `binderId` is null for a binder that does not exist yet. Call inside the write's own
 * transaction, before anything is written.
 */
export function assertGrowthFitsSync(
  tx: Tx,
  binderId: string | null,
  pagesToAdd: number,
  slotsPerPage: number,
  message: string = NO_ROOM_MESSAGE,
): void {
  const [{ slotRows }] = tx.select({ slotRows: count() }).from(slots).all();
  let lastPageIndex: number | null = null;
  if (binderId !== null) {
    [{ lastPageIndex }] = tx
      .select({ lastPageIndex: max(pages.pageIndex) })
      .from(pages)
      .where(eq(pages.binderId, binderId))
      .all();
  }
  if (!growthFitsBackup({ existingSlotRows: slotRows, lastPageIndex, pagesToAdd, slotsPerPage })) {
    throw new UserFacingError(message);
  }
}

/**
 * Add enough pages at the end of a binder to hold `slotCount` more pockets,
 * inside the caller's synchronous transaction. Returns the new slot ids in
 * ordinal order.
 */
export function appendPagesForSlotsSync(tx: Tx, binderId: string, slotCount: number): string[] {
  const [binder] = tx
    .select({ layout: binders.layout })
    .from(binders)
    .where(eq(binders.id, binderId))
    .all();
  if (!binder) throw new Error(`binder ${binderId} not found`);
  const [{ maxIndex }] = tx
    .select({ maxIndex: max(pages.pageIndex) })
    .from(pages)
    .where(eq(pages.binderId, binderId))
    .all();
  const { slotsPerPage } = layoutSpec(binder.layout);
  const pageCount = Math.ceil(slotCount / slotsPerPage);
  // Covers every re-sort and unstack; callers with a more specific message check first.
  assertGrowthFitsSync(tx, binderId, pageCount, slotsPerPage);
  const built = buildPages(binder.layout, binderId, (maxIndex ?? -1) + 1, pageCount, randomUUID);
  tx.insert(pages).values(built.pages).run();
  // One page of slots per insert keeps the bound-parameter count small.
  for (const page of built.pages) {
    tx.insert(slots)
      .values(built.slots.filter((s) => s.pageId === page.id))
      .run();
  }
  return built.slots.map((s) => s.id);
}
