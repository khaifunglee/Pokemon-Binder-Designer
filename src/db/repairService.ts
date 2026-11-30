import { and, asc, eq, gt, max } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';

import { MAX_COPIES } from '../lib/binder/limits';
import { layoutSpec } from '../lib/binder/layout';
import { buildPages } from '../lib/binder/provision';
import { isEmptyRepairPlan, planRepair } from '../lib/backup/repair';
import type { RepairBinderSlots, RepairCounts, RepairPlan } from '../lib/backup/repair';
import type { Db } from './client';
import { binders, collection, pages, slots } from './schema';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

const NOTHING_REPAIRED: RepairCounts = { pocketsSplit: 0, ownedCapped: 0, namesCleaned: 0 };

/** Slots of only the binders that hold an oversized pocket; clean data loads nothing. */
function loadOversizedBinders(tx: Tx): RepairBinderSlots[] {
  const hasOversized = tx
    .select({ id: slots.id })
    .from(slots)
    .where(gt(slots.quantity, MAX_COPIES))
    .limit(1)
    .all();
  if (hasOversized.length === 0) return [];

  const binderIds = tx
    .selectDistinct({ binderId: pages.binderId })
    .from(slots)
    .innerJoin(pages, eq(slots.pageId, pages.id))
    .where(gt(slots.quantity, MAX_COPIES))
    .all()
    .map((row) => row.binderId);

  return binderIds.flatMap((binderId) => {
    const [binder] = tx
      .select({ layout: binders.layout })
      .from(binders)
      .where(eq(binders.id, binderId))
      .all();
    if (!binder) return [];
    const binderSlots = tx
      .select({
        slotId: slots.id,
        pageIndex: pages.pageIndex,
        slotIndex: slots.slotIndex,
        cardId: slots.cardId,
        variant: slots.variant,
        quantity: slots.quantity,
        condition: slots.condition,
      })
      .from(slots)
      .innerJoin(pages, eq(slots.pageId, pages.id))
      .where(eq(pages.binderId, binderId))
      .orderBy(asc(pages.pageIndex), asc(slots.slotIndex))
      .all();
    return [{ binderId, slotsPerPage: layoutSpec(binder.layout).slotsPerPage, slots: binderSlots }];
  });
}

function applyNewPages(tx: Tx, plan: RepairPlan): void {
  for (const added of plan.newPages) {
    const [binder] = tx
      .select({ layout: binders.layout })
      .from(binders)
      .where(eq(binders.id, added.binderId))
      .all();
    if (!binder) continue;
    const [{ maxIndex }] = tx
      .select({ maxIndex: max(pages.pageIndex) })
      .from(pages)
      .where(eq(pages.binderId, added.binderId))
      .all();
    const built = buildPages(binder.layout, added.binderId, (maxIndex ?? -1) + 1, added.pageCount, randomUUID);
    const { slotsPerPage } = layoutSpec(binder.layout);
    for (const fill of added.fills) {
      const target = built.slots[fill.pageOffset * slotsPerPage + fill.slotIndex];
      target.cardId = fill.cardId;
      target.variant = fill.variant;
      target.quantity = fill.quantity;
      target.condition = fill.condition;
    }
    tx.insert(pages).values(built.pages).run();
    // One page of slots per insert keeps the bound-parameter count small.
    for (const page of built.pages) {
      tx.insert(slots)
        .values(built.slots.filter((s) => s.pageId === page.id))
        .run();
    }
  }
}

/**
 * Startup repair for rows written before the 999-copy cap and binder name
 * cleaning: they fail the backup self-check, which blocks backup and restore.
 * One synchronous transaction (drizzle's expo-sqlite transactions do not
 * await), so a repair is all-or-nothing. Updated timestamps are left alone:
 * this is not a user edit.
 */
export function repairStoredData(db: Db): RepairCounts {
  return db.transaction((tx) => {
    const binderSlots = loadOversizedBinders(tx);
    const oversizedOwned = tx
      .select({ cardId: collection.cardId, variant: collection.variant, quantityOwned: collection.quantityOwned })
      .from(collection)
      .where(gt(collection.quantityOwned, MAX_COPIES))
      .all();
    const binderNames = tx.select({ id: binders.id, name: binders.name }).from(binders).all();

    const plan = planRepair({ binderNames, binderSlots, collection: oversizedOwned });
    if (isEmptyRepairPlan(plan)) return NOTHING_REPAIRED;

    for (const update of plan.slotQuantities) {
      tx.update(slots).set({ quantity: update.quantity }).where(eq(slots.id, update.slotId)).run();
    }
    for (const fill of plan.fills) {
      tx.update(slots)
        .set({ cardId: fill.cardId, variant: fill.variant, quantity: fill.quantity, condition: fill.condition })
        .where(eq(slots.id, fill.slotId))
        .run();
    }
    applyNewPages(tx, plan);
    for (const cap of plan.collectionCaps) {
      tx.update(collection)
        .set({ quantityOwned: MAX_COPIES })
        .where(and(eq(collection.cardId, cap.cardId), eq(collection.variant, cap.variant)))
        .run();
    }
    for (const rename of plan.renames) {
      tx.update(binders).set({ name: rename.name }).where(eq(binders.id, rename.binderId)).run();
    }

    return {
      pocketsSplit: plan.pocketsSplit,
      ownedCapped: plan.collectionCaps.length,
      namesCleaned: plan.renames.length,
    };
  });
}
