/**
 * Variant stacking: with a binder's variant_stacking on, the variants of one
 * card share a pocket (the other variants show as badges read live from
 * `collection`), while copies of the same print each get their own pocket.
 * Pockets with a null variant are never keyed on: nothing says what they hold.
 */

/** A pocket for stack-on planning, in ordinal order (page, then slot). */
export interface StackSlot {
  slotId: string;
  cardId: string | null;
  variant: string | null;
}

export type PlacementResolution =
  | { action: 'stack'; slotId: string }
  | { action: 'place'; slotId: string; markOwned: boolean; markSpares: boolean };

/**
 * Where a placed card goes and what it marks owned. A stack only flashes the
 * existing pocket; the caller marks the variant owned whatever the setting,
 * because the user explicitly added it to that pocket.
 */
export function resolvePlacement(input: {
  stacking: boolean;
  placeMarksOwned: boolean;
  targetSlotId: string;
  cardId: string;
  variant: string;
  /** Every pocket of the target binder, in page then slot order. */
  binderPockets: readonly StackSlot[];
  /** Any pocket in any binder, other than the target, holds this card + variant. */
  printPlacedElsewhere: boolean;
}): PlacementResolution {
  if (input.stacking) {
    const holdsCard = input.binderPockets.filter(
      (p) => p.cardId === input.cardId && p.variant !== null,
    );
    // Same print already here: copies get their own pocket, so fall through to place.
    const printInBinder = holdsCard.some((p) => p.variant === input.variant);
    const otherVariant = holdsCard.find((p) => p.variant !== input.variant);
    if (!printInBinder && otherVariant) {
      return { action: 'stack', slotId: otherVariant.slotId };
    }
  }
  return {
    action: 'place',
    slotId: input.targetSlotId,
    markOwned: input.placeMarksOwned,
    markSpares: input.placeMarksOwned && input.printPlacedElsewhere,
  };
}

/**
 * Drag & drop: with stacking on, dropping a card onto a different variant of
 * the same card merges them (the target keeps its variant). Anything else,
 * including the same print, swaps as any drop does.
 */
export function resolveDrop(input: {
  stacking: boolean;
  source: { cardId: string | null; variant: string | null };
  target: { cardId: string | null; variant: string | null };
}): 'merge' | 'swap' {
  const { source, target } = input;
  const merges =
    input.stacking &&
    source.cardId !== null &&
    source.cardId === target.cardId &&
    source.variant !== null &&
    target.variant !== null &&
    source.variant !== target.variant;
  return merges ? 'merge' : 'swap';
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
