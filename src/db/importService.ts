import { asc, eq } from 'drizzle-orm';

import { matchCardInSet, planImport, resolveSetRef } from '../lib/import/resolve';
import type { CardRef } from '../lib/import/resolve';
import type { ImportRow } from '../lib/import/types';
import { appendPagesForSlotsSync } from './appendPages';
import { listSetCards } from './cards';
import type { Db } from './client';
import { markOwnedSync } from './collectionService';
import { layoutSpec } from '../lib/binder/layout';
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
      const match = matchCardInSet(row, cardRefs);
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
}

/**
 * Mark everything in the file owned, and fill the binder's empty pockets (in
 * page order) with prints it does not already hold, growing the binder when
 * it runs out of room. Import marks owned whatever the "placing marks owned"
 * setting says. One synchronous transaction, so all-or-nothing.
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

    const targets = pockets.filter((p) => p.cardId === null).map((p) => p.slotId);
    const missing = plan.placements.length - targets.length;
    if (missing > 0) targets.push(...appendPagesForSlotsSync(tx, binderId, missing));

    plan.placements.forEach((placement, i) => {
      tx.update(slots)
        .set({ cardId: placement.cardId, variant: placement.variant, quantity: 1, condition: null })
        .where(eq(slots.id, targets[i]))
        .run();
    });

    markOwnedSync(tx, plan.owned);
    tx.update(binders).set({ updatedAt: new Date() }).where(eq(binders.id, binderId)).run();

    const pagesAdded =
      missing > 0 ? Math.ceil(missing / layoutSpec(binder.layout).slotsPerPage) : 0;
        return {
      pocketsFilled: plan.placements.length,
      pagesAdded,
      sparesMarked: plan.sparesCount,
    };
  });
}
