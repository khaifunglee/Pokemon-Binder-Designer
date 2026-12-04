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
  /** The card's base print (`cards.variants[0]`); it never gets a badge. */
  baseVariant: string | null;
  /** Variants of this card owned in `collection`, already in display order. */
  ownedVariants: readonly string[];
  stacking: boolean;
}

/**
 * Badges for one pocket: the placed variant (unless base), then, when
 * stacking, "+" badges for other owned variants in `ownedVariants` order.
 */
export function pocketBadges(input: PocketBadgeInput): string[] {
  const { placedVariant, baseVariant, ownedVariants, stacking } = input;
  const badges: string[] = [];
  if (placedVariant !== null && placedVariant !== baseVariant) {
    badges.push(labelFor(placedVariant));
  }
  if (stacking) {
    for (const variant of ownedVariants) {
      if (variant === baseVariant || variant === placedVariant) continue;
      badges.push(`+${labelFor(variant)}`);
    }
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
