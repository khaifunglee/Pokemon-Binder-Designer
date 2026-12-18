import type { BinderRow } from '../../db/schema';
import { foldText } from '../search';
import type { HomeFilter, HomeSort } from '../settings';

export interface HomeListOptions {
  filter: HomeFilter;
  sort: HomeSort;
  /** Free text matched against the binder name (substring, case- and accent-insensitive). */
  query: string;
}

/** The home page's binder list: filtered by kind and name, then sorted. Input is not mutated. */
export function listForHome(binders: readonly BinderRow[], options: HomeListOptions): BinderRow[] {
  const needle = foldText(options.query.trim());
  const shown = binders.filter(
    (binder) =>
      (options.filter === 'all' || binder.kind === options.filter) &&
      (needle === '' || foldText(binder.name).includes(needle)),
  );
  // Array.prototype.sort is stable, so equal keys keep their input order.
  switch (options.sort) {
    case 'modified':
      return shown.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
    case 'created':
      return shown.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    case 'name':
      return shown.sort((a, b) => foldText(a.name).localeCompare(foldText(b.name)));
  }
}

/** "3 binders · 1204 cards owned"; owned counts each card + variant in the collection once. */
export function summaryLine(binderCount: number, ownedCount: number): string {
  const binders = `${binderCount} ${binderCount === 1 ? 'binder' : 'binders'}`;
  const cards = `${ownedCount} ${ownedCount === 1 ? 'card' : 'cards'} owned`;
  return `${binders} · ${cards}`;
}
