import type { OrganizePlan } from './organize';

/**
 * One card's move on a single page after a re-sort, as slot indexes on that page.
 * `from: null` = the card arrives from another page; `to: null` = it leaves for one.
 * The variant travels with the card so a template can tell whether that printing is owned.
 */
export type AppliedMove = { from: number | null; to: number | null; cardId: string; variant: string | null };

/**
 * The card moves the Apply animation plays on one page. Cards that stay in their pocket
 * produce nothing. At most one move per target pocket (slides and arrivals) plus one per
 * current pocket (departures), so the result is bounded by the page size, never the binder's.
 */
export function pageMoves(
  plan: Pick<OrganizePlan, 'current' | 'target' | 'targetSource' | 'slotsPerPage'>,
  pageIndex: number,
): AppliedMove[] {
  const { current, target, targetSource, slotsPerPage } = plan;
  const base = pageIndex * slotsPerPage;
  const end = base + slotsPerPage;
  const isOnPage = (ordinal: number) => ordinal >= base && ordinal < end;
  const moves: AppliedMove[] = [];

  for (let ordinal = base; ordinal < end && ordinal < target.length; ordinal++) {
    const contents = target[ordinal];
    const source = targetSource[ordinal];
    if (contents === null || source === null || source === ordinal) continue;
    moves.push({
      from: isOnPage(source) ? source - base : null,
      to: ordinal - base,
      cardId: contents.cardId,
      variant: contents.variant,
    });
  }

  // Where each of this page's current cards ends up (the target that names it as source).
  const destinationOf = new Map<number, number>();
  targetSource.forEach((source, ordinal) => {
    if (source !== null && isOnPage(source)) destinationOf.set(source, ordinal);
  });
  for (let ordinal = base; ordinal < end && ordinal < current.length; ordinal++) {
    const contents = current[ordinal];
    if (contents === null) continue;
    const destination = destinationOf.get(ordinal);
    if (destination !== undefined && isOnPage(destination)) continue;
    moves.push({ from: ordinal - base, to: null, cardId: contents.cardId, variant: contents.variant });
  }

  return moves;
}
