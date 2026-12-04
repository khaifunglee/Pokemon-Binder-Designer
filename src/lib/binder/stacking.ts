/**
 * Variant stacking: when a binder has variant_stacking on, adding a card
 * that already lives in the binder stacks onto the existing pocket
 * (quantity + 1) instead of filling a second pocket. Task 7 replaces
 * resolvePlacement; the stack on/off planners below are the new model.
 */

import { MAX_COPIES } from './limits';

export interface StackCandidate {
  slotId: string;
  cardId: string | null;
  quantity: number;
}

export type PlacementResolution =
  | { action: 'stack'; slotId: string; newQuantity: number }
  | { action: 'place' };

export function resolvePlacement(opts: {
  variantStacking: boolean;
  cardId: string;
  existing: StackCandidate[];
}): PlacementResolution {
  if (!opts.variantStacking) return { action: 'place' };
  // A full stack takes no more copies, so the next one gets its own pocket.
  const match = opts.existing.find((s) => s.cardId === opts.cardId && s.quantity < MAX_COPIES);
  if (!match) return { action: 'place' };
  return { action: 'stack', slotId: match.slotId, newQuantity: match.quantity + 1 };
}

/** A pocket for stack-on planning, in ordinal order (page, then slot). */
export interface StackSlot {
  slotId: string;
  cardId: string | null;
  variant: string | null;
}

export interface StackOnPlan {
  clears: string[];
  /** Variants that were merged away and must stay owned. */
  ownVariants: { cardId: string; variant: string }[];
}

/**
 * Turning stacking ON: each card keeps its first pocket; pockets holding a
 * different variant of the same card are cleared and their variant marked owned.
 * Pockets with no variant are left alone, since nothing says what they hold.
 */
export function planStackOn(slots: readonly StackSlot[]): StackOnPlan {
  const plan: StackOnPlan = { clears: [], ownVariants: [] };
  const keeperVariant = new Map<string, string>();
  const seenOwn = new Set<string>();
  for (const slot of slots) {
    if (slot.cardId === null || slot.variant === null) continue;
    const keeper = keeperVariant.get(slot.cardId);
    if (keeper === undefined) {
      keeperVariant.set(slot.cardId, slot.variant);
      continue;
    }
    if (keeper === slot.variant) continue;
    plan.clears.push(slot.slotId);
    const key = `${slot.cardId}\u0000${slot.variant}`;
    if (seenOwn.has(key)) continue;
    seenOwn.add(key);
    plan.ownVariants.push({ cardId: slot.cardId, variant: slot.variant });
  }
  return plan;
}

export interface StackOffPlan {
  /** One new pocket each, in card order then owned-variant order. */
  fills: { cardId: string; variant: string }[];
}

/**
 * Turning stacking OFF: every owned variant of a card in the binder that has
 * no pocket of its own gets one. Bounded by owned variants per card (a handful),
 * never by copy counts. Null-variant pockets mark the card as present only.
 */
export function planStackOff(
  slots: readonly StackSlot[],
  ownedVariantsByCard: ReadonlyMap<string, readonly string[]>,
): StackOffPlan {
  const heldByCard = new Map<string, Set<string>>();
  for (const slot of slots) {
    if (slot.cardId === null) continue;
    const held = heldByCard.get(slot.cardId) ?? new Set<string>();
    if (slot.variant !== null) held.add(slot.variant);
    heldByCard.set(slot.cardId, held);
  }
  const fills: StackOffPlan['fills'] = [];
  // Map preserves insertion order, which is the order of first appearance.
  for (const [cardId, held] of heldByCard) {
    for (const variant of ownedVariantsByCard.get(cardId) ?? []) {
      if (!held.has(variant)) fills.push({ cardId, variant });
    }
  }
  return { fills };
}
