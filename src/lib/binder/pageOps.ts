/** Returns a copy of `pages` with the page at `from` moved to `to` (0-based). */
export function movedPageOrder<T>(pages: readonly T[], from: number, to: number): T[] {
  const inRange = (index: number) => Number.isInteger(index) && index >= 0 && index < pages.length;
  if (!inRange(from) || !inRange(to)) throw new Error('page index out of range');
  const reordered = [...pages];
  const [moved] = reordered.splice(from, 1);
  reordered.splice(to, 0, moved);
  return reordered;
}

/** Confirmation text for deleting a page that holds cards; `pageNumber` is 1-based. */
export function deletePageMessage(pageNumber: number, cardCount: number): string {
  if (cardCount === 1) {
    return `Page ${pageNumber} holds 1 card. It'll be removed from this binder but stay in your collection.`;
  }
  return `Page ${pageNumber} holds ${cardCount} cards. They'll be removed from this binder but stay in your collection.`;
}
