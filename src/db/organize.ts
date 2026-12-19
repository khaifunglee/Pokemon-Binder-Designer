import { asc, eq } from 'drizzle-orm';

import { pocketFingerprint } from '../lib/binder/fingerprint';
import { normaliseGroupOrder } from '../lib/binder/groupKeys';
import { layoutSpec } from '../lib/binder/layout';
import { assertPlanKeepsEveryCard, buildSequence, targetsFromSequence } from '../lib/binder/organize';
import type { OrganizePlan, OrganizeSlot, PocketContents } from '../lib/binder/organize';
import type { SortableEntry } from '../lib/binder/sort';
import { appendPagesForSlotsSync, type Tx } from './appendPages';
import { assertCollectionBinder, assertSortableBinder, isFlexibleTemplateBinder } from './binderGuards';
import type { Db } from './client';
import {
  isGroupedStrategy,
  loadOrganizeSlotsSync,
  readBinderSync,
  toContents,
  type ApplyResult,
  type OrganizeStrategy,
  type PreparedOrganizePlan,
} from './organizeSlots';
import { binders, pages, slots } from './schema';
import type { SortStrategy } from './schema';
import { applyTemplateOrganizeSync, prepareTemplateOrganizePlan } from './templateOrganize';
import { loadBinderCatalogue, syncPocketsTolerant } from './templateService';

export type { OrganizePlan } from '../lib/binder/organize';
export { asColourGroupKey, type ApplyResult, type PreparedOrganizePlan } from './organizeSlots';

/** Each pocket's slot id and contents, in ordinal (page, then slot) order. */
function readPocketsSync(tx: Tx | Db, binderId: string): { slotId: string; contents: PocketContents | null }[] {
  return tx
    .select({ slotId: slots.id, cardId: slots.cardId, variant: slots.variant, condition: slots.condition })
    .from(slots)
    .innerJoin(pages, eq(slots.pageId, pages.id))
    .where(eq(pages.binderId, binderId))
    .orderBy(asc(pages.pageIndex), asc(slots.slotIndex))
    .all()
    .map((row) => ({ slotId: row.slotId, contents: toContents(row) }));
}

/** The plan plus the pockets it was built from (the move list needs their card names). */
export function prepareOrganizePlan(
  db: Db,
  binderId: string,
  strategy: OrganizeStrategy,
  groupOrder?: readonly string[],
): { plan: OrganizePlan; organizeSlots: OrganizeSlot[] } {
  const binder = readBinderSync(db, binderId);
  assertCollectionBinder(binder);

  const organizeSlots = loadOrganizeSlotsSync(db, binderId);
  const entries: SortableEntry[] = organizeSlots
    .filter((s) => s.contents !== null && s.sortable !== null)
    .map((s) => ({ slotId: s.slotId, ...s.sortable! }));

  const fullGroupOrder = isGroupedStrategy(strategy)
    ? normaliseGroupOrder(strategy, groupOrder ?? binder.groupOrder?.[strategy])
    : null;
  const { slotsPerPage } = layoutSpec(binder.layout);
  const { sequence, groups } = buildSequence(entries, strategy, {
    slotsPerPage,
    groupOrder: fullGroupOrder ?? undefined,
  });

  const current = organizeSlots.map((s) => s.contents);
  const { pagesToAdd, target, targetSource, movedCount } = targetsFromSequence(
    organizeSlots,
    sequence,
    slotsPerPage,
  );
  // Before any write: a plan that loses a pocket's card must never reach Apply.
  assertPlanKeepsEveryCard(current, target, targetSource);

  const pendingColourCount =
    strategy === 'colour-gradient'
      ? entries.filter((entry) => entry.colour?.group === 'pending').length
      : 0;

  return {
    plan: {
      binderId,
      strategy,
      groupOrder: fullGroupOrder,
      fingerprint: pocketFingerprint(current),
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
  };
}

/**
 * Works out a re-sort without writing anything. For grouped sorts the order defaults
 * to the binder's saved order for that strategy.
 */
export function buildOrganizePlan(
  db: Db,
  binderId: string,
  strategy: OrganizeStrategy,
  groupOrder?: readonly string[],
): OrganizePlan {
  return prepareOrganizePlan(db, binderId, strategy, groupOrder).plan;
}

/**
 * The plan for any sortable binder: collection binders as prepareOrganizePlan, flexible
 * templates over every pocket in their scope's natural order. Template pockets are synced
 * with the catalogue first, so the plan covers the same pockets the binder screen shows.
 */
export async function prepareBinderOrganizePlan(
  db: Db,
  binderId: string,
  strategy: OrganizeStrategy,
  groupOrder?: readonly string[],
): Promise<PreparedOrganizePlan> {
  const binder = readBinderSync(db, binderId);
  if (binder.kind === 'collection') {
    return { ...prepareOrganizePlan(db, binderId, strategy, groupOrder), sleeved: null };
  }
  assertSortableBinder(binder);
  const catalogue = await loadBinderCatalogue(db, binderId);
  await syncPocketsTolerant(db, binderId, catalogue);
  return prepareTemplateOrganizePlan(db, binderId, strategy, groupOrder, catalogue.natural);
}

export async function planOrganize(
  db: Db,
  binderId: string,
  strategy: OrganizeStrategy,
  groupOrder?: readonly string[],
): Promise<OrganizePlan> {
  return (await prepareBinderOrganizePlan(db, binderId, strategy, groupOrder)).plan;
}

function samePocket(a: PocketContents | null, b: PocketContents | null): boolean {
  if (a === null || b === null) return a === b;
  return a.cardId === b.cardId && a.variant === b.variant && a.condition === b.condition;
}

/**
 * Writes a plan exactly as built, in one synchronous transaction: added pages, changed
 * pockets, then the strategy, group order and updated_at. If the binder's pockets no
 * longer match the plan's fingerprint it writes nothing and returns 'stale'. Flexible
 * templates go to applyTemplateOrganizeSync, which moves whole slot rows.
 */
export function applyOrganizePlan(db: Db, plan: OrganizePlan): ApplyResult {
  return db.transaction((tx): ApplyResult => {
    const binder = readBinderSync(tx, plan.binderId);
    if (isFlexibleTemplateBinder(binder)) return applyTemplateOrganizeSync(tx, binder, plan);
    assertCollectionBinder(binder);

    const pockets = readPocketsSync(tx, plan.binderId);
    const current = pockets.map((p) => p.contents);
    if (pocketFingerprint(current) !== plan.fingerprint) return { status: 'stale' };
    // Checked against the stored pockets, so even a fingerprint collision can't drop a card.
    assertPlanKeepsEveryCard(current, plan.target, plan.targetSource);

    const slotIds = pockets.map((p) => p.slotId);
    if (plan.pagesToAdd > 0) {
      slotIds.push(...appendPagesForSlotsSync(tx, plan.binderId, plan.pagesToAdd * plan.slotsPerPage));
    }
    if (slotIds.length !== plan.target.length) {
      // Throwing rolls the added pages back with everything else.
      throw new Error('organize plan does not fit the binder');
    }

    let changed = 0;
    plan.target.forEach((after, ordinal) => {
      const before = ordinal < current.length ? current[ordinal] : null;
      if (samePocket(before, after)) return;
      tx.update(slots)
        .set(
          after === null
            ? { cardId: null, variant: null, condition: null }
            : { cardId: after.cardId, variant: after.variant, condition: after.condition },
        )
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
      .where(eq(binders.id, plan.binderId))
      .run();

    return { status: 'applied', changed };
  });
}

/**
 * Re-sorts from the binder's current contents and writes the result straight away
 * (the move list's "Update anyway"). Returns pockets changed.
 */
export async function autoOrganize(
  db: Db,
  binderId: string,
  strategy: SortStrategy,
): Promise<number> {
  if (strategy === 'custom') return 0;
  const { plan } = await prepareBinderOrganizePlan(db, binderId, strategy);
  const result = applyOrganizePlan(db, plan);
  // Applied as soon as it is built (no user step in between), so a stale plan is unexpected.
  if (result.status === 'stale') throw new Error('organize plan went stale while applying');
  return result.changed;
}
