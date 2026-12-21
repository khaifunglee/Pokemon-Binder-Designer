import { stackPocketByCard } from './stacking';

/** Short pocket-badge text per TCGdex variant key. */
export const VARIANT_BADGE_LABELS: Readonly<Record<string, string>> = {
  normal: 'Normal',
  holofoil: 'Holo',
  reverseHolofoil: 'RH',
  '1stEditionNormal': '1st',
  '1stEditionHolofoil': '1st Holo',
  unlimited: 'Unl',
  unlimitedHolofoil: 'Unl Holo',
};

export function variantBadgeLabel(variant: string): string {
  // Unknown or manual variant keys fall back to the key so nothing is hidden.
  return VARIANT_BADGE_LABELS[variant] ?? variant;
}

export interface PocketBadgeInput {
  placedVariant: string | null;
  /**
   * The card's base print (`cards.variants[0]`). When it is in the pocket it is
   * the main card and gets no badge; every other variant there gets "+".
   */
  baseVariant: string | null;
  /** Variants of this card owned in `collection`, already in display order. */
  ownedVariants: readonly string[];
  stacking: boolean;
}

/**
 * Badges for one pocket. The pocket holds the placed variant plus, when
 * stacking, the card's owned variants. Display only: `slots.variant` is not
 * changed.
 * - Base print in the pocket: it is the main card, no badge; every other
 *   variant there gets "+Label" ("+RH" says the pocket holds more than one).
 * - No base print: the placed variant gets a plain label first, then other
 *   owned variants (stacking only) get "+Label".
 * "+" badges follow `ownedVariants` order; a placed variant missing from it
 * comes first.
 */
export function pocketBadges(input: PocketBadgeInput): string[] {
  const { placedVariant, baseVariant, ownedVariants, stacking } = input;
  const stacked = stacking ? ownedVariants : [];
  const baseInPocket =
    baseVariant !== null && (placedVariant === baseVariant || stacked.includes(baseVariant));

  if (baseInPocket) {
    const inPocket =
      placedVariant !== null && !stacked.includes(placedVariant)
        ? [placedVariant, ...stacked]
        : stacked;
    return inPocket.filter((variant) => variant !== baseVariant).map((variant) => `+${variantBadgeLabel(variant)}`);
  }

  const badges: string[] = [];
  if (placedVariant !== null) badges.push(variantBadgeLabel(placedVariant));
  for (const variant of stacked) {
    if (variant === placedVariant) continue;
    badges.push(`+${variantBadgeLabel(variant)}`);
  }
  return badges;
}

/**
 * Owned variants in the card's own `variants` order, then unknown/manual ones
 * alphabetically, so badges keep a stable position between renders.
 */
export function orderOwnedVariants(
  owned: ReadonlySet<string> | undefined,
  cardVariants: readonly string[],
): string[] {
  if (!owned) return [];
  const known = cardVariants.filter((variant) => owned.has(variant));
  const extra = [...owned].filter((variant) => !cardVariants.includes(variant)).sort();
  return [...known, ...extra];
}

export interface BadgePocket {
  slotId: string;
  cardId: string | null;
  variant: string | null;
  /** The card's `variants` (base print first); empty for an empty pocket. */
  cardVariants: readonly string[];
}

/**
 * Variants that have a pocket of their own in the binder, per card (e.g. from
 * mirror capture). They are already visible, so a stack pocket doesn't repeat
 * them as stacked variants.
 */
export function pocketedVariantsByCard(
  pockets: readonly { cardId: string | null; variant: string | null }[],
): Map<string, Set<string>> {
  const pocketedByCard = new Map<string, Set<string>>();
  for (const pocket of pockets) {
    if (pocket.cardId === null || pocket.variant === null) continue;
    const set = pocketedByCard.get(pocket.cardId) ?? new Set<string>();
    set.add(pocket.variant);
    pocketedByCard.set(pocket.cardId, set);
  }
  return pocketedByCard;
}

/**
 * The variants a stacking binder holds without a pocket row of their own, per
 * stack pocket (slot id): the card's owned variants minus those that have a
 * pocket of their own. Further copies of a card get none. `pockets` must be in
 * page then slot order.
 */
export function stackedVariantsBySlot(
  pockets: readonly { slotId: string; cardId: string | null; variant: string | null }[],
  ownedByCard: ReadonlyMap<string, readonly string[]>,
): Map<string, string[]> {
  const stackPockets = stackPocketByCard(pockets);
  const pocketedByCard = pocketedVariantsByCard(pockets);
  const result = new Map<string, string[]>();
  for (const [cardId, slotId] of stackPockets) {
    const pocketed = pocketedByCard.get(cardId);
    result.set(slotId, (ownedByCard.get(cardId) ?? []).filter((variant) => !pocketed?.has(variant)));
  }
  return result;
}

/**
 * Badges for every pocket of a binder, keyed by slot id. `pockets` must be in
 * page then slot order. With stacking on, only each card's stack pocket (see
 * stackPocketByCard) shows "+" badges for its other owned variants, except
 * variants that have a pocket of their own in this binder; further copies
 * show just their own variant, as with stacking off.
 */
export function binderBadges(
  pockets: readonly BadgePocket[],
  ownedByCard: ReadonlyMap<string, ReadonlySet<string>>,
  stacking: boolean,
): Map<string, string[]> {
  const stackPockets = stackPocketByCard(pockets);
  const pocketedByCard = pocketedVariantsByCard(pockets);
  const result = new Map<string, string[]>();
  for (const pocket of pockets) {
    const cardId = pocket.cardId;
    if (cardId === null) {
      result.set(pocket.slotId, []);
      continue;
    }
    const pocketed = pocketedByCard.get(cardId);
    result.set(
      pocket.slotId,
      pocketBadges({
        placedVariant: pocket.variant,
        baseVariant: pocket.cardVariants[0] ?? null,
        ownedVariants: orderOwnedVariants(
          ownedByCard.get(cardId),
          pocket.cardVariants,
        ).filter((variant) => variant === pocket.variant || !pocketed?.has(variant)),
        stacking: stacking && stackPockets.get(cardId) === pocket.slotId,
      }),
    );
  }
  return result;
}
