/**
 * Stable keys for the groups of each grouped sort. The user's drag order is
 * stored as these keys (binders.group_order), so renaming a key is a data
 * migration. No React imports: this file is shared by pure sort logic.
 */

export const COLOUR_GROUP_KEYS = [
  'red',
  'brown',
  'gold',
  'yellow',
  'green',
  'blue',
  'purple',
  'pink',
  'light',
  'white',
  'grey',
  'black',
  'trainer',
] as const;
export type ColourGroupKey = (typeof COLOUR_GROUP_KEYS)[number];

/** Fixed-position groups at the end; the user cannot reorder these. */
export const COLOUR_TAIL_KEYS = ['no-image', 'pending'] as const;

export const ENERGY_GROUP_KEYS = [
  'grass',
  'fire',
  'water',
  'lightning',
  'psychic',
  'fighting',
  'darkness',
  'metal',
  'fairy',
  'dragon',
  'colorless',
  'trainer',
  'energy',
] as const;
export const ENERGY_TAIL_KEYS = ['other'] as const;

/** Index = the rarity bucket number used by the sort today. */
export const RARITY_GROUP_KEYS = [
  'common',
  'rare',
  'ex-v',
  'ultra',
  'illustration',
  'special-illustration',
  'gold',
  'promo-other',
] as const;

export const GROUPED_STRATEGIES = ['colour-gradient', 'energy-type', 'rarity'] as const;
export type GroupedStrategy = (typeof GROUPED_STRATEGIES)[number];

export type GroupOrder = Partial<Record<GroupedStrategy, string[]>>;

const DRAGGABLE_KEYS: Record<GroupedStrategy, readonly string[]> = {
  'colour-gradient': COLOUR_GROUP_KEYS,
  'energy-type': ENERGY_GROUP_KEYS,
  rarity: RARITY_GROUP_KEYS,
};

const TAIL_KEYS: Record<GroupedStrategy, readonly string[]> = {
  'colour-gradient': COLOUR_TAIL_KEYS,
  'energy-type': ENERGY_TAIL_KEYS,
  rarity: [],
};

/** The draggable keys in their default order (tail keys excluded). */
export function defaultGroupOrder(strategy: GroupedStrategy): string[] {
  return [...DRAGGABLE_KEYS[strategy]];
}

export function tailKeys(strategy: GroupedStrategy): readonly string[] {
  return TAIL_KEYS[strategy];
}

/**
 * Repairs a stored order: drops unknown and repeated keys, then inserts each
 * missing key right after the nearest earlier default key already present
 * (at the front when there is none). Keeps old data valid if keys are added.
 */
export function normaliseGroupOrder(
  strategy: GroupedStrategy,
  stored: readonly string[] | undefined,
): string[] {
  const defaults = DRAGGABLE_KEYS[strategy];
  const result: string[] = [];
  for (const key of stored ?? []) {
    if (defaults.includes(key) && !result.includes(key)) result.push(key);
  }
  defaults.forEach((key, defaultIndex) => {
    if (result.includes(key)) return;
    let insertAt = 0;
    for (let earlier = defaultIndex - 1; earlier >= 0; earlier--) {
      const position = result.indexOf(defaults[earlier]);
      if (position !== -1) {
        insertAt = position + 1;
        break;
      }
    }
    result.splice(insertAt, 0, key);
  });
  return result;
}

export const GROUP_LABELS: Record<string, string> = {
  red: 'Red',
  brown: 'Brown',
  gold: 'Gold',
  yellow: 'Yellow',
  green: 'Green',
  blue: 'Blue',
  purple: 'Purple',
  pink: 'Pink',
  light: 'Light',
  white: 'White',
  grey: 'Grey',
  black: 'Black',
  trainer: 'Trainer',
  'no-image': 'No image',
  pending: 'Not sorted yet',
  grass: 'Grass',
  fire: 'Fire',
  water: 'Water',
  lightning: 'Lightning',
  psychic: 'Psychic',
  fighting: 'Fighting',
  darkness: 'Darkness',
  metal: 'Metal',
  fairy: 'Fairy',
  dragon: 'Dragon',
  colorless: 'Colorless',
  energy: 'Energy',
  other: 'Other',
  common: 'Common',
  rare: 'Rare',
  'ex-v': 'ex & V',
  ultra: 'Ultra',
  illustration: 'Illustration',
  'special-illustration': 'Special illustration',
  'promo-other': 'Promo & other',
};
