import { asc, eq } from 'drizzle-orm';

import { orderOwnedVariants } from '../lib/binder/badges';
import { planStackOff, planStackOn } from '../lib/binder/stacking';
import type { StackSlot } from '../lib/binder/stacking';
import { appendPagesForSlotsSync } from './appendPages';
import { assertCollectionBinder } from './binderGuards';
import type { Tx } from './appendPages';
import { markOwnedSync } from './collectionService';
import type { Db } from './client';
import { binders, cards, collection, pages, slots } from './schema';

type DbOrTx = Db | Tx;

function loadStackSlots(db: DbOrTx, binderId: string): StackSlot[] {
  return db
    .select({ slotId: slots.id, cardId: slots.cardId, variant: slots.variant })
    .from(slots)
    .innerJoin(pages, eq(slots.pageId, pages.id))
    .where(eq(pages.binderId, binderId))
    .orderBy(asc(pages.pageIndex), asc(slots.slotIndex))
    .all();
}

/** Owned variants of the cards placed in this binder, in card-variant order. */
export function loadOwnedVariantsByCard(db: DbOrTx, binderId: string): Map<string, string[]> {
  const rows = db
    .selectDistinct({
      cardId: collection.cardId,
      variant: collection.variant,
      cardVariants: cards.variants,
    })
    .from(collection)
    .innerJoin(cards, eq(collection.cardId, cards.id))
    .innerJoin(slots, eq(slots.cardId, collection.cardId))
    .innerJoin(pages, eq(slots.pageId, pages.id))
    .where(eq(pages.binderId, binderId))
    .all();

  const ownedSets = new Map<string, Set<string>>();
  const cardVariants = new Map<string, readonly string[]>();
  for (const row of rows) {
    const set = ownedSets.get(row.cardId) ?? new Set<string>();
    set.add(row.variant);
    ownedSets.set(row.cardId, set);
    cardVariants.set(row.cardId, row.cardVariants);
  }
  const ordered = new Map<string, string[]>();
  for (const [cardId, owned] of ownedSets) {
    ordered.set(cardId, orderOwnedVariants(owned, cardVariants.get(cardId) ?? []));
  }
  return ordered;
}

/**
 * The binder's stacking setting is written in the same transaction as the
 * pocket changes, so the two can never disagree (a declined or failed change
 * leaves both as they were).
 */
function setStackingSync(tx: Tx, binderId: string, stacking: boolean): void {
  const [binder] = tx.select({ kind: binders.kind }).from(binders).where(eq(binders.id, binderId)).all();
  if (!binder) throw new Error(`binder ${binderId} not found`);
  // Variant stacking is a collection-binder setting; template pockets are fixed by scope.
  assertCollectionBinder(binder);
  tx.update(binders)
    .set({ variantStacking: stacking, updatedAt: new Date() })
    .where(eq(binders.id, binderId))
    .run();
}

/** How many pockets stacking would free. Pure read, for the confirm dialog. */
export function countStackOn(db: DbOrTx, binderId: string): number {
  return planStackOn(loadStackSlots(db, binderId)).clears.length;
}

/** How many variants splitting would give their own pocket. Pure read. */
export function countStackOff(db: DbOrTx, binderId: string): number {
  return planStackOff(loadStackSlots(db, binderId), loadOwnedVariantsByCard(db, binderId)).fills
    .length;
}

/**
 * Turns stacking ON: other variants of a card move into its first pocket and
 * show as badges. Their variants are marked owned (without spares) so the
 * badges survive. Returns pockets freed. One synchronous transaction with the
 * setting itself, so all-or-nothing.
 */
export function stackVariants(db: Db, binderId: string): number {
  return db.transaction((tx) => {
    setStackingSync(tx, binderId, true);
    const plan = planStackOn(loadStackSlots(tx, binderId));
    if (plan.clears.length === 0) return 0;
    markOwnedSync(tx, plan.ownVariants.map((own) => ({ ...own, spares: false })));
    for (const slotId of plan.clears) {
      tx.update(slots)
        .set({ cardId: null, variant: null, condition: null })
        .where(eq(slots.id, slotId))
        .run();
    }
    return plan.clears.length;
  });
}

/**
 * Turns stacking OFF: each owned variant without a pocket fills the next empty
 * pocket after its card (see planStackOff), adding pages at the end when none
 * follows. Returns pockets filled. One transaction with the setting itself.
 */
export function unstackVariants(db: Db, binderId: string): number {
  return db.transaction((tx) => {
    setStackingSync(tx, binderId, false);
    const current = loadStackSlots(tx, binderId);
    const { fills } = planStackOff(current, loadOwnedVariantsByCard(tx, binderId));
    if (fills.length === 0) return 0;

    const needNew = fills.filter((fill) => fill.slotId === null).length;
    const appended = needNew > 0 ? appendPagesForSlotsSync(tx, binderId, needNew) : [];
    let nextAppended = 0;

    for (const fill of fills) {
      const targetSlotId = fill.slotId ?? appended[nextAppended++];
      tx.update(slots)
        .set({ cardId: fill.cardId, variant: fill.variant, condition: null })
        .where(eq(slots.id, targetSlotId))
        .run();
    }
    return fills.length;
  });
}
