/** What "Move (tap a pocket)" remembers about the pocket it was chosen on. */
export interface MoveSource {
  slotId: string;
  cardId: string | null;
  variant: string | null;
}

interface PocketLike {
  slot: { id: string; cardId: string | null; variant: string | null };
}

/**
 * The source pocket as it is now, or null if it is gone or holds something else. A sort,
 * import or page delete can land while the move banner is up.
 */
export function findMoveSource<P extends PocketLike>(
  pages: readonly { pockets: readonly P[] }[],
  source: MoveSource,
): P | null {
  for (const page of pages) {
    const pocket = page.pockets.find((candidate) => candidate.slot.id === source.slotId);
    if (pocket) {
      const unchanged =
        pocket.slot.cardId === source.cardId && pocket.slot.variant === source.variant;
      return unchanged ? pocket : null;
    }
  }
  return null;
}
