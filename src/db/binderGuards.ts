import type { BinderRow } from './schema';

/**
 * Template binders lay their pockets out from their scope, so re-sorting, page growth
 * and page tools would break that layout. Services that only make sense for collection
 * binders call this before they write.
 */
export function assertCollectionBinder(binder: Pick<BinderRow, 'kind'>): void {
  if (binder.kind !== 'collection') throw new Error('collection binders only');
}
