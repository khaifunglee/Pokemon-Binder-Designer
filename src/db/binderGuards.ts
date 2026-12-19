import { isFlexibleScope, parseTemplateScope } from '../lib/template/scope';
import type { BinderRow } from './schema';

/**
 * Template binders lay their pockets out from their scope, so re-sorting, page growth
 * and page tools would break that layout. Services that only make sense for collection
 * binders call this before they write.
 */
export function assertCollectionBinder(binder: Pick<BinderRow, 'kind'>): void {
  if (binder.kind !== 'collection') throw new Error('collection binders only');
}

/**
 * Artist and Pokémon templates: their pockets are keyed by card, so they can be re-sorted and
 * dragged like a collection binder. The stored scope is parsed, so a bad value never counts.
 */
export function isFlexibleTemplateBinder(binder: Pick<BinderRow, 'kind' | 'templateScope'>): boolean {
  return binder.kind === 'template' && isFlexibleScope(parseTemplateScope(binder.templateScope));
}

/** Sorting is for collection binders and flexible templates; set and Pokédex templates keep Restore order. */
export function assertSortableBinder(binder: Pick<BinderRow, 'kind' | 'templateScope'>): void {
  if (binder.kind !== 'collection' && !isFlexibleTemplateBinder(binder)) {
    throw new Error('collection binders or flexible templates only');
  }
}
