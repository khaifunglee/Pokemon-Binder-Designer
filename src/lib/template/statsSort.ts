import { compareCollectorNumbers } from '../binder/sort';
import { foldText } from '../search';
import type { TemplateScope } from './scope';

export type StatsSortKey =
  | 'set-number'
  | 'price-desc'
  | 'price-asc'
  | 'pokedex'
  | 'print-date'
  | 'name';

export const STATS_SORT_LABELS: readonly (readonly [StatsSortKey, string])[] = [
  ['set-number', 'Set + number'],
  ['price-desc', 'Price high to low'],
  ['price-asc', 'Price low to high'],
  ['pokedex', 'Pokédex number'],
  ['print-date', 'Print date (newest first)'],
  ['name', 'Name'],
];

/** Pokédex templates list their missing cards by species; other scopes by set. null = scope not loaded yet. */
export function defaultStatsSortKey(scopeType: TemplateScope['type'] | null): StatsSortKey {
  return scopeType === 'pokedex' ? 'pokedex' : 'set-number';
}

/** What the comparators read from one row (a missing pocket now, an owned card in step 8c). */
export interface StatsSortItem {
  priceUsd: number | null;
  /** '' when the set has no release date. */
  setReleaseDate: string;
  setId: string;
  number: string;
  dexNumber: number | null;
  name: string;
}

/** Undated sets go after every dated set, in either direction. */
function compareDates(a: string, b: string, direction: 'asc' | 'desc'): number {
  if (a === b) return 0;
  if (a === '') return 1;
  if (b === '') return -1;
  const ascending = a < b ? -1 : 1;
  return direction === 'asc' ? ascending : -ascending;
}

function compareSetNumber(a: StatsSortItem, b: StatsSortItem): number {
  return (
    compareDates(a.setReleaseDate, b.setReleaseDate, 'asc') ||
    a.setId.localeCompare(b.setId) ||
    compareCollectorNumbers(a.number, b.number)
  );
}

/** Unpriced rows last whichever way the prices run. */
function comparePrice(a: StatsSortItem, b: StatsSortItem, direction: 'asc' | 'desc'): number {
  if (a.priceUsd === null && b.priceUsd === null) return 0;
  if (a.priceUsd === null) return 1;
  if (b.priceUsd === null) return -1;
  return direction === 'asc' ? a.priceUsd - b.priceUsd : b.priceUsd - a.priceUsd;
}

function compareDex(a: StatsSortItem, b: StatsSortItem): number {
  if (a.dexNumber === b.dexNumber) return 0;
  if (a.dexNumber === null) return 1;
  if (b.dexNumber === null) return -1;
  return a.dexNumber - b.dexNumber;
}

function compareFor(key: StatsSortKey): (a: StatsSortItem, b: StatsSortItem) => number {
  switch (key) {
    case 'set-number':
      return compareSetNumber;
    case 'price-desc':
      return (a, b) => comparePrice(a, b, 'desc');
    case 'price-asc':
      return (a, b) => comparePrice(a, b, 'asc');
    case 'pokedex':
      return compareDex;
    case 'print-date':
      return (a, b) => compareDates(a.setReleaseDate, b.setReleaseDate, 'desc');
    case 'name':
      return (a, b) => foldText(a.name).localeCompare(foldText(b.name));
  }
}

/** A sorted copy; every key falls back to set + number on ties, and the sort is stable. */
export function sortStatsItems<T>(
  items: readonly T[],
  key: StatsSortKey,
  read: (item: T) => StatsSortItem,
): T[] {
  const compare = compareFor(key);
  return [...items].sort((a, b) => {
    const left = read(a);
    const right = read(b);
    return compare(left, right) || compareSetNumber(left, right);
  });
}
