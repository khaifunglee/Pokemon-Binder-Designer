export interface ImportBlock {
  /** Ordinal into the pocket list (page-then-slot order); may equal its length. */
  startIndex: number;
  /** New pockets to append after the existing ones to complete the block. */
  pocketsToAppend: number;
}

/**
 * Choose where an import's new pockets go, as one unbroken run.
 *
 * Runs deliberately cross page boundaries: a real binder is read as a
 * continuous sequence of pockets, so a block that spans pages 3-4 is as
 * contiguous as one inside a page. The first empty run that is long enough
 * wins; otherwise the block starts after the last filled pocket, reusing any
 * short empty tail and appending the remainder (never skipping past it).
 */
export function findImportBlock(
  pockets: readonly { cardId: string | null }[],
  blockSize: number,
): ImportBlock | null {
  if (blockSize <= 0) return null;

  let runStart = 0;
  let afterLastFilled = 0;
  for (let i = 0; i < pockets.length; i++) {
    if (pockets[i].cardId !== null) {
      runStart = i + 1;
      afterLastFilled = i + 1;
    } else if (i + 1 - runStart >= blockSize) {
      return { startIndex: runStart, pocketsToAppend: 0 };
    }
  }
  return {
    startIndex: afterLastFilled,
    pocketsToAppend: Math.max(0, blockSize - (pockets.length - afterLastFilled)),
  };
}
