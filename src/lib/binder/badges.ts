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

function labelFor(variant: string): string {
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
    return inPocket.filter((variant) => variant !== baseVariant).map((variant) => `+${labelFor(variant)}`);
  }

  const badges: string[] = [];
  if (placedVariant !== null) badges.push(labelFor(placedVariant));
  for (const variant of stacked) {
    if (variant === placedVariant) continue;
    badges.push(`+${labelFor(variant)}`);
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
