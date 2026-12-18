import { asc, count, eq, max } from 'drizzle-orm';
import * as FileSystem from 'expo-file-system/legacy';

import { errorSummary } from '../lib/errorSummary';
import { findImportBlock } from '../lib/import/block';
import { assertImportFileFits, growthFitsBackup } from '../lib/import/limits';
import { planImport, resolveRowSets, resolveRows } from '../lib/import/resolve';
import type { CardRef } from '../lib/import/resolve';
import type {
  ImportProblem,
  ImportResolution,
  ImportRow,
  MatchedImportRow,
} from '../lib/import/types';
import { appendPagesForSlotsSync } from './appendPages';
import { assertCollectionBinder } from './binderGuards';
import { listSetCards } from './cards';
import type { Db } from './client';
import { markOwnedSync } from './collectionService';
import { layoutSpec } from '../lib/binder/layout';
import { UserFacingError } from '../lib/userFacingError';
import { binders, pages, sets, slots } from './schema';

export type { ImportProblem, ImportResolution, MatchedImportRow };

/**
 * Read a picked CSV, checking its size on disk first so a huge file is never
 * read into memory. The picker's own size isn't trusted: it can be missing or
 * differ from the copy actually read.
 */
export async function readImportText(uri: string): Promise<string> {
  const info = await FileSystem.getInfoAsync(uri);
  // A missing file fails in the read below, with the screen's generic message.
  if (info.exists) assertImportFileFits(info.size);
  return FileSystem.readAsStringAsync(uri);
}

/** Whether a URI points inside the app cache, with no ".." segment to climb out. */
function isInsideCacheDirectory(uri: string): boolean {
  const cacheDirectory = FileSystem.cacheDirectory;
  if (!cacheDirectory || !uri.startsWith(cacheDirectory)) return false;
  let decoded: string;
  try {
    decoded = decodeURIComponent(uri);
  } catch {
    return false;
  }
  return !decoded.split('/').includes('..');
}

/**
 * Delete the picker's cached copy of an imported CSV, so a collection export
 * doesn't stay on disk after the import. Only cache copies are deleted, never
 * the user's own file; a failed delete is logged and otherwise ignored.
 */
export async function deletePickedFileCopy(uri: string): Promise<void> {
  if (!isInsideCacheDirectory(uri)) return;
  try {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch (e) {
    console.warn('Could not delete the imported file copy', errorSummary(e));
  }
}

/**
 * Resolve parsed CSV rows to concrete cards against the local catalogue. Rows
 * referencing unknown sets, or sets with no cards yet, become problems, never
 * failures. No network: the catalogue is synced into SQLite separately.
 */
export async function resolveImport(
  db: Db,
  rows: ImportRow[],
): Promise<ImportResolution> {
  const allSets = await db
    .select({ id: sets.id, name: sets.name, ptcgoCode: sets.ptcgoCode })
    .from(sets);

  // Each row's set is resolved once, here; resolveRows reuses the result.
  const rowSets = resolveRowSets(rows, allSets);

  // Load cards only for sets some row resolves to, once each.
  const cardsBySet = new Map<string, CardRef[]>();
  for (const resolution of rowSets) {
    if (resolution.status !== 'resolved' || cardsBySet.has(resolution.set.id)) continue;
    cardsBySet.set(
      resolution.set.id,
      (await listSetCards(db, resolution.set.id)).map((c) => ({
        id: c.id,
        name: c.name,
        number: c.number,
        variants: c.variants,
      })),
    );
  }

  return resolveRows(rows, allSets, (setId) => cardsBySet.get(setId) ?? [], rowSets);
}

export interface ImportApplyResult {
  pocketsFilled: number;
  pagesAdded: number;
  /** Cards the file listed more than once; marked as having spares. */
  sparesMarked: number;
  /** 1-based page ordinals the placed block spans; null when nothing was placed. */
  firstPage: number | null;
  lastPage: number | null;
}

/**
 * Mark everything in the file owned, and place the prints the binder does not
 * already hold as one unbroken run of pockets: the first empty gap big enough,
 * else after the last filled pocket (reusing a short empty tail), adding pages
 * as needed. Other empty pockets are left alone. Import marks owned whatever
 * the "placing marks owned" setting says. One synchronous transaction, so all-or-nothing.
 */
export function applyImport(
  db: Db,
  binderId: string,
  matched: MatchedImportRow[],
): ImportApplyResult {
  return db.transaction((tx) => {
    const [binder] = tx.select().from(binders).where(eq(binders.id, binderId)).all();
    if (!binder) throw new Error(`binder ${binderId} not found`);
    // Templates take imports through applyImportOwnedOnly and their put-in list instead.
    assertCollectionBinder(binder);

    const pockets = tx
      .select({ slotId: slots.id, cardId: slots.cardId, variant: slots.variant })
      .from(slots)
      .innerJoin(pages, eq(slots.pageId, pages.id))
      .where(eq(pages.binderId, binderId))
      .orderBy(asc(pages.pageIndex), asc(slots.slotIndex))
      .all();

    const plan = planImport(
      matched.map((m) => ({ cardId: m.cardId, variant: m.variant, quantity: m.row.quantity })),
      binder.variantStacking,
      pockets,
    );

    const placementCount = plan.placements.length;
    const block = findImportBlock(pockets, placementCount);
    const slotsPerPage = layoutSpec(binder.layout).slotsPerPage;
    const pocketsToAppend = block?.pocketsToAppend ?? 0;
    const pagesAdded = Math.ceil(pocketsToAppend / slotsPerPage);
    const targets = block
      ? pockets.slice(block.startIndex, block.startIndex + placementCount).map((p) => p.slotId)
      : [];

    if (pagesAdded > 0) {
      // Checked before any write: past these limits the next backup would not restore.
      const [{ slotRows }] = tx.select({ slotRows: count() }).from(slots).all();
      const [{ lastPageIndex }] = tx
        .select({ lastPageIndex: max(pages.pageIndex) })
        .from(pages)
        .where(eq(pages.binderId, binderId))
        .all();
      const fits = growthFitsBackup({
        existingSlotRows: slotRows,
        lastPageIndex,
        pagesToAdd: pagesAdded,
        slotsPerPage,
      });
      if (!fits) {
        throw new UserFacingError(
          'This import would make the binder too big to back up. Split the file and import it into separate binders.',
        );
      }
      // A loop, not push(...spread): spreading a huge array can hit the engine's argument limit.
      for (const slotId of appendPagesForSlotsSync(tx, binderId, pocketsToAppend)) targets.push(slotId);
    }

    plan.placements.forEach((placement, i) => {
      tx.update(slots)
        .set({ cardId: placement.cardId, variant: placement.variant, condition: null })
        .where(eq(slots.id, targets[i]))
        .run();
    });

    markOwnedSync(tx, plan.owned);
    tx.update(binders).set({ updatedAt: new Date() }).where(eq(binders.id, binderId)).run();

    return {
      pocketsFilled: plan.placements.length,
      pagesAdded,
      sparesMarked: plan.sparesCount,
      firstPage: block ? Math.floor(block.startIndex / slotsPerPage) + 1 : null,
      lastPage: block ? Math.floor((block.startIndex + placementCount - 1) / slotsPerPage) + 1 : null,
    };
  });
}

/**
 * Mark everything in the file owned and place nothing: no slots, pages or
 * binders are touched. Template binders pick the cards up through their
 * put-in list. One synchronous transaction, so all-or-nothing.
 */
export function applyImportOwnedOnly(
  db: Db,
  matched: MatchedImportRow[],
): { cardsMarked: number; sparesMarked: number } {
  return db.transaction((tx) => {
    // No binder, so no stacking and no pockets: only plan.owned is used.
    const plan = planImport(
      matched.map((m) => ({ cardId: m.cardId, variant: m.variant, quantity: m.row.quantity })),
      false,
      [],
    );
    markOwnedSync(tx, plan.owned);
    return { cardsMarked: plan.owned.length, sparesMarked: plan.sparesCount };
  });
}
