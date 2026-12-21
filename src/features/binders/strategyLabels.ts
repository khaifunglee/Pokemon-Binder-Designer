import type { SortStrategy } from '../../db/schema';

export const STRATEGY_LABELS: [Exclude<SortStrategy, 'custom'>, string][] = [
  ['energy-type', 'Energy type'],
  ['colour-gradient', 'Colour'],
  ['rarity', 'Rarity'],
  ['pokedex', 'Pokédex'],
  ['master-set', 'Master set'],
];

/** Flexible templates sort every pocket in one scope, so "Master set" reads as the scope's release order. */
const FLEXIBLE_MASTER_SET_LABEL = 'Release order';

export function strategyLabelsFor(flexibleTemplate: boolean): [Exclude<SortStrategy, 'custom'>, string][] {
  if (!flexibleTemplate) return STRATEGY_LABELS;
  return STRATEGY_LABELS.map(([strategy, label]) => [
    strategy,
    strategy === 'master-set' ? FLEXIBLE_MASTER_SET_LABEL : label,
  ]);
}

export function strategyLabel(strategy: Exclude<SortStrategy, 'custom'>, flexibleTemplate: boolean): string {
  return strategyLabelsFor(flexibleTemplate).find(([value]) => value === strategy)?.[1] ?? strategy;
}
