import { asc, eq } from 'drizzle-orm';

import { orderOwnedVariants } from '../lib/binder/badges';
import { planStackOff, planStackOn } from '../lib/binder/stacking';
import type { StackSlot } from '../lib/binder/stacking';
import { appendPagesForSlotsSync } from './appendPages';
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
function loadOwnedVariantsByCard(db: DbOrTx, binderId: string): Map<string, string[]> {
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

function touchBinderSync(tx: Tx, binderId: string): void {
  tx.update(binders).set({ updatedAt: new Date() }).where(eq(binders.id, binderId)).run();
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
 * Stacking ON: other variants of a card move into its first pocket and show as
 * badges. Their variants are marked owned (without spares) so the badges
 * survive. Returns pockets freed. One synchronous transaction, so all-or-nothing.
 */
export function stackVariants(db: Db, binderId: string): number {
  return db.transaction((tx) => {
    const plan = planStackOn(loadStackSlots(tx, binderId));
    if (plan.clears.length === 0) return 0;
    markOwnedSync(tx, plan.ownVariants.map((own) => ({ ...own, spares: false })));
    for (const slotId of plan.clears) {
      tx.update(slots)
        .set({ cardId: null, variant: null, quantity: 1, condition: null })
        .where(eq(slots.id, slotId))
        .run();
    }
    touchBinderSync(tx, binderId);
    return plan.clears.length;
  });
}

/**
 * Stacking OFF: each owned variant without a pocket fills the first empty
 * pockets in order, adding pages at the end when the binder runs out.
 * Returns pockets filled.
 */
export function unstackVariants(db: Db, binderId: string): number {
  return db.transaction((tx) => {
    const current = loadStackSlots(tx, binderId);
    const { fills } = planStackOff(current, loadOwnedVariantsByCard(tx, binderId));
    if (fills.length === 0) return 0;

    const targetSlotIds = current.filter((s) => s.cardId === null).map((s) => s.slotId);
    const missing = fills.length - targetSlotIds.length;
    if (missing > 0) {
      targetSlotIds.push(...appendPagesForSlotsSync(tx, binderId, missing));
    }

    fills.forEach((fill, i) => {
      tx.update(slots)
        .set({ cardId: fill.cardId, variant: fill.variant, quantity: 1, condition: null })
        .where(eq(slots.id, targetSlotIds[i]))
        .run();
    });
    touchBinderSync(tx, binderId);
    return fills.length;
  });
}
