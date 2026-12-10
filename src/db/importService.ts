import { asc, count, eq, max } from 'drizzle-orm';

import { findImportBlock } from '../lib/import/block';
import { growthFitsBackup } from '../lib/import/limits';
import { matchCardInSet, planImport, resolveSetRef } from '../lib/import/resolve';
import type { CardRef } from '../lib/import/resolve';
import type { ImportRow } from '../lib/import/types';
import { appendPagesForSlotsSync } from './appendPages';
import { listSetCards } from './cards';
import type { Db } from './client';
import { markOwnedSync } from './collectionService';
import { layoutSpec } from '../lib/binder/layout';
import { UserFacingError } from '../lib/userFacingError';
import { binders, pages, sets, slots } from './schema';

export interface MatchedImportRow {
  row: ImportRow;
  cardId: string;
  cardName: string;
  setId: string;
  variant: string;
}

export interface ImportProblem {
  line: number;
  detail: string;
}

export interface ImportResolution {
  matched: MatchedImportRow[];
  problems: ImportProblem[];
}

/**
 * Resolve parsed CSV rows to concrete cards. Downloads referenced sets on
 * demand (once); rows referencing unknown or undownloadable sets become
 * problems, never failures.
 */
export async function resolveImport(
  db: Db,
  rows: ImportRow[],
): Promise<ImportResolution> {
  const allSets = await db
    .select({ id: sets.id, name: sets.name, ptcgoCode: sets.ptcgoCode })
    .from(sets);

  const matched: MatchedImportRow[] = [];
  const problems: ImportProblem[] = [];
  const rowsBySet = new Map<string, ImportRow[]>();

  for (const row of rows) {
    const ref = resolveSetRef(row, allSets);
    if (!ref) {
      problems.push({
        line: row.line,
        detail: `set not recognized: "${row.setCode ?? row.setName ?? '?'}"`,
      });
      continue;
    }
    const group = rowsBySet.get(ref.id) ?? [];
    group.push(row);
    rowsBySet.set(ref.id, group);
  }

  for (const [setId, setRows] of rowsBySet) {
    const cardRefs: CardRef[] = (await listSetCards(db, setId)).map((c) => ({
      id: c.id,
      name: c.name,
      number: c.number,
      variants: c.variants,
    }));

    for (const row of setRows) {
      if (cardRefs.length === 0) {
        problems.push({
          line: row.line,
          detail: `set not downloaded yet: ${allSets.find((s) => s.id === setId)?.name ?? setId}`,
        });
        continue;
      }
      const match = matchCardInSet(row, cardRefs, setId);
      if (match.status === 'matched') {
        matched.push({
          row,
          cardId: match.card.id,
          cardName: match.card.name,
          setId,
          variant: match.variant,
        });
      } else {
        problems.push({
          line: row.line,
          detail:
            match.status === 'no-card'
              ? `no card "${row.name ?? row.number}" in ${setId}`
              : `ambiguous match for "${row.name ?? row.number}" in ${setId}`,
        });
      }
    }
  }

  // Keep source-file order for the preview.
  matched.sort((a, b) => a.row.line - b.row.line);
  problems.sort((a, b) => a.line - b.line);
  return { matched, problems };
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
