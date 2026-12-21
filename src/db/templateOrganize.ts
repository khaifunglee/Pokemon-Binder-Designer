import { eq } from 'drizzle-orm';

import { slotFingerprint, type FingerprintSlot } from '../lib/binder/fingerprint';
import { normaliseGroupOrder } from '../lib/binder/groupKeys';
import { layoutSpec } from '../lib/binder/layout';
import { assertPlanKeepsEveryCard, targetsFromSequence } from '../lib/binder/organize';
import type { OrganizePlan, PocketContents } from '../lib/binder/organize';
import type { PocketKey } from '../lib/template/pockets';
import { templateSortSequence } from '../lib/template/templateSort';
import { appendPagesForSlotsSync, type Tx } from './appendPages';
import { assertSortableBinder, isFlexibleTemplateBinder } from './binderGuards';
import type { Db } from './client';
import {
  isGroupedStrategy,
  loadOrganizeSlotsSync,
  readBinderSync,
  type ApplyResult,
  type OrganizeStrategy,
  type PreparedOrganizePlan,
} from './organizeSlots';
import { binders, slots } from './schema';
import type { BinderRow } from './schema';
import { assertGrowthFitsSync, readTemplateSlotRowsSync } from './templateService';

/**
 * Sorting a flexible (artist / Pokémon) template with the collection organize engine. A pocket
 * moves as a whole slot row: its card, variant and seen card (the physical sleeve), so ownership
 * never changes. The plan's fingerprint is slotFingerprint over every slot row, so a toggle, an
 * added card or a drag since the plan makes Apply refuse it.
 */

// Template card pockets never store a condition; the plan compares contents the same way.
function templateContents(row: FingerprintSlot): PocketContents | null {
  return row.cardId === null ? null : { cardId: row.cardId, variant: row.variant, condition: null };
}

function assertFlexibleTemplate(binder: BinderRow): void {
  assertSortableBinder(binder);
  if (!isFlexibleTemplateBinder(binder)) throw new Error('flexible templates only');
}

/**
 * Works out a re-sort of a flexible template without writing anything. `natural` is the scope's
 * natural order (ScopeCatalogue.natural); the caller loads it and syncs pockets first.
 */
export function prepareTemplateOrganizePlan(
  db: Db,
  binderId: string,
  strategy: OrganizeStrategy,
  groupOrder: readonly string[] | undefined,
  natural: readonly PocketKey[],
): PreparedOrganizePlan {
  const binder = readBinderSync(db, binderId);
  assertFlexibleTemplate(binder);

  const slotRows = readTemplateSlotRowsSync(db, binderId);
  const organizeSlots = loadOrganizeSlotsSync(db, binderId).map((slot, ordinal) => {
    // Both reads are in page/slot order within one synchronous turn, so they line up.
    if (slotRows[ordinal]?.slotId !== slot.slotId) throw new Error('template slot reads disagree');
    return { ...slot, contents: templateContents(slotRows[ordinal]) };
  });
  if (organizeSlots.length !== slotRows.length) throw new Error('template slot reads disagree');

  const fullGroupOrder = isGroupedStrategy(strategy)
    ? normaliseGroupOrder(strategy, groupOrder ?? binder.groupOrder?.[strategy])
    : null;
  const { slotsPerPage } = layoutSpec(binder.layout);
  const { sequence, groups } = templateSortSequence(organizeSlots, natural, strategy, {
    slotsPerPage,
    groupOrder: fullGroupOrder ?? undefined,
  });

  const current = organizeSlots.map((s) => s.contents);
  const { pagesToAdd, target, targetSource, movedCount } = targetsFromSequence(
    organizeSlots,
    sequence,
    slotsPerPage,
  );
  assertPlanKeepsEveryCard(current, target, targetSource);

  const pendingColourCount =
    strategy === 'colour-gradient'
      ? organizeSlots.filter((s) => s.contents !== null && s.sortable?.colour?.group === 'pending').length
      : 0;

  return {
    plan: {
      binderId,
      strategy,
      groupOrder: fullGroupOrder,
      fingerprint: slotFingerprint(slotRows),
      slotsPerPage,
      pagesToAdd,
      current,
      target,
      targetSource,
      groups,
      movedCount,
      pendingColourCount,
    },
    organizeSlots,
    sleeved: slotRows.map((row) => row.seenCardId !== null),
  };
}

type PocketRowValues = Omit<FingerprintSlot, 'slotId'>;

const EMPTY_ROW: PocketRowValues = { cardId: null, variant: null, seenCardId: null, dexNumber: null };

function sameRow(a: PocketRowValues, b: PocketRowValues): boolean {
  return (
    a.cardId === b.cardId && a.variant === b.variant && a.seenCardId === b.seenCardId && a.dexNumber === b.dexNumber
  );
}

/**
 * Writes a template plan inside the caller's transaction: added pages, then each pocket whose
 * row changes, then the strategy, group order and updated_at. Returns 'stale' and writes
 * nothing if any slot row changed since the plan was built.
 */
export function applyTemplateOrganizeSync(tx: Tx, binder: BinderRow, plan: OrganizePlan): ApplyResult {
  assertFlexibleTemplate(binder);
  const rows = readTemplateSlotRowsSync(tx, binder.id);
  if (slotFingerprint(rows) !== plan.fingerprint) return { status: 'stale' };
  const current = rows.map(templateContents);
  // Checked against the stored rows, so even a fingerprint collision can't drop a pocket.
  assertPlanKeepsEveryCard(current, plan.target, plan.targetSource);

  const slotIds = rows.map((row) => row.slotId);
  if (plan.pagesToAdd > 0) {
    // Checked before any write: past these limits the next backup would not restore.
    assertGrowthFitsSync(tx, binder.id, plan.pagesToAdd, plan.slotsPerPage);
    slotIds.push(...appendPagesForSlotsSync(tx, binder.id, plan.pagesToAdd * plan.slotsPerPage));
  }
  if (slotIds.length !== plan.target.length) {
    // Throwing rolls the added pages back with everything else.
    throw new Error('organize plan does not fit the binder');
  }

  let changed = 0;
  plan.targetSource.forEach((source, ordinal) => {
    // Added pages' slots start empty.
    const before = ordinal < rows.length ? rows[ordinal] : EMPTY_ROW;
    const after = source === null ? EMPTY_ROW : rows[source];
    if (sameRow(before, after)) return;
    tx.update(slots)
      .set({
        cardId: after.cardId,
        variant: after.variant,
        seenCardId: after.seenCardId,
        // Flexible template pockets are keyed by card: no condition, no Pokédex number.
        condition: null,
        dexNumber: null,
      })
      .where(eq(slots.id, slotIds[ordinal]))
      .run();
    changed++;
  });

  const strategy = plan.strategy;
  tx.update(binders)
    .set({
      sortStrategy: strategy,
      updatedAt: new Date(),
      ...(isGroupedStrategy(strategy) && plan.groupOrder !== null
        ? { groupOrder: { ...(binder.groupOrder ?? {}), [strategy]: plan.groupOrder } }
        : {}),
    })
    .where(eq(binders.id, binder.id))
    .run();

  return { status: 'applied', changed };
}
