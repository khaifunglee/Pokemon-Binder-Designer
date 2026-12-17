import type { SortStrategy } from '../../db/schema';

export const STRATEGY_LABELS: [Exclude<SortStrategy, 'custom'>, string][] = [
  ['energy-type', 'Energy type'],
  ['colour-gradient', 'Colour'],
  ['rarity', 'Rarity'],
  ['pokedex', 'Pokédex'],
  ['master-set', 'Master set'],
];
