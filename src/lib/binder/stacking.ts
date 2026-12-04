/**
 * Variant stacking: when a binder has variant_stacking on, adding a card
 * that already lives in the binder stacks onto the existing pocket
 * (quantity + 1) instead of filling a second pocket.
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

/** Slot state for retroactive stack/unstack planning, in ordinal order. */
export interface StackSlotState {
  slotId: string;
  cardId: string | null;
  variant: string | null;
  quantity: number;
  condition: string | null;
}

export interface ConsolidatePlan {
  /** First pocket of each duplicated card gets the summed quantity. */
  updates: { slotId: string; quantity: number }[];
  /** The other duplicates empty out. */
  clears: string[];
}

/**
 * Turning stacking ON with duplicates already placed: combine every
 * pocket holding the same card into the earliest pocket.
 */
export function planConsolidate(slots: StackSlotState[]): ConsolidatePlan {
  const byCard = new Map<string, StackSlotState[]>();
  for (const s of slots) {
    if (s.cardId === null) continue;
    const list = byCard.get(s.cardId) ?? [];
    list.push(s);
    byCard.set(s.cardId, list);
  }
  const plan: ConsolidatePlan = { updates: [], clears: [] };
  for (const group of byCard.values()) {
    if (group.length < 2) continue;
    let total = group[0].quantity;
    const cleared: string[] = [];
    for (const s of group.slice(1)) {
      // Copies that would overfill the stack stay in their own pocket.
      if (total + s.quantity > MAX_COPIES) continue;
      total += s.quantity;
      cleared.push(s.slotId);
    }
    if (cleared.length === 0) continue;
    plan.updates.push({ slotId: group[0].slotId, quantity: total });
    plan.clears.push(...cleared);
  }
  return plan;
}

export interface UnstackPlan {
  /** Stacked pockets keep the copies that did not get a pocket of their own (1 normally). */
  updates: { slotId: string; quantity: number }[];
  /** Copies that need pockets of their own, in source order. */
  overflow: { cardId: string; variant: string | null; condition: string | null }[];
}

/**
 * Turning stacking OFF: split every stacked pocket into singles. The
 * caller places the overflow into empty pockets (adding pages if needed).
 */
export function planUnstack(slots: StackSlotState[]): UnstackPlan {
  const plan: UnstackPlan = { updates: [], overflow: [] };
  for (const s of slots) {
    if (s.cardId === null || s.quantity <= 1) continue;
    // Defensive cap for rows stored before MAX_COPIES existed: the original
    // pocket keeps the rest rather than dropping them.
    const overflowCount = Math.min(s.quantity - 1, MAX_COPIES - 1);
    plan.updates.push({ slotId: s.slotId, quantity: s.quantity - overflowCount });
    for (let i = 0; i < overflowCount; i++) {
      plan.overflow.push({ cardId: s.cardId, variant: s.variant, condition: s.condition });
    }
  }
  return plan;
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
