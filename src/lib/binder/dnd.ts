/**
 * Drop-target resolution for drag & drop. Pure math over the page-grid
 * geometry so it can run in worklets and be unit-tested.
 */

export interface GridGeometry {
  /** Top-left of the grid in window coordinates. */
  originX: number;
  originY: number;
  pocketWidth: number;
  pocketHeight: number;
  gap: number;
  rows: number;
  cols: number;
}

/**
 * Slot index under a window point, or null when outside the grid.
 * Points in the gap between pockets snap to the nearest cell, so drops
 * don't fail on pixel-perfect misses.
 */
export function pocketAt(
  geom: GridGeometry,
  x: number,
  y: number,
): number | null {
  'worklet';
  const cellW = geom.pocketWidth + geom.gap;
  const cellH = geom.pocketHeight + geom.gap;
  const relX = x - geom.originX + geom.gap / 2;
  const relY = y - geom.originY + geom.gap / 2;
  if (relX < 0 || relY < 0) return null;
  const col = Math.floor(relX / cellW);
  const row = Math.floor(relY / cellH);
  if (col >= geom.cols || row >= geom.rows) return null;
  return row * geom.cols + col;
}

export type EdgeDirection = -1 | 0 | 1;

/** Which page-flip edge (if any) a window x-coordinate is hovering. */
export function edgeDirection(
  x: number,
  windowWidth: number,
  edgeWidth: number,
): EdgeDirection {
  'worklet';
  if (x <= edgeWidth) return -1;
  if (x >= windowWidth - edgeWidth) return 1;
  return 0;
}

/** Top-left of a pocket in the geometry's coordinates; the inverse of pocketAt. */
export function pocketOrigin(geom: GridGeometry, index: number): { x: number; y: number } {
  'worklet';
  const row = Math.floor(index / geom.cols);
  const col = index % geom.cols;
  return {
    x: geom.originX + col * (geom.pocketWidth + geom.gap),
    y: geom.originY + row * (geom.pocketHeight + geom.gap),
  };
}

/**
 * Top-left that centres a dragged card on the finger, in its container's coordinates. The
 * finger is in window coordinates, and the container starts below the screen's header.
 */
export function floatingCardOrigin(
  finger: { x: number; y: number },
  containerOrigin: { x: number; y: number },
  card: { width: number; height: number },
): { x: number; y: number } {
  'worklet';
  return {
    x: finger.x - containerOrigin.x - card.width / 2,
    y: finger.y - containerOrigin.y - card.height / 2,
  };
}

/**
 * Where a dragged chip would land in a horizontal strip: the number of other chips whose
 * center lies left of the dragged chip's center. `lefts`/`widths` are the chips' measured
 * layout in strip order; `offset` is how far the chip has moved. -1 when nothing is dragged.
 */
export function chipDropIndex(
  lefts: readonly number[],
  widths: readonly number[],
  dragIndex: number,
  offset: number,
): number {
  'worklet';
  if (dragIndex < 0 || dragIndex >= lefts.length || dragIndex >= widths.length) return -1;
  const center = lefts[dragIndex] + widths[dragIndex] / 2 + offset;
  let index = 0;
  for (let i = 0; i < lefts.length && i < widths.length; i++) {
    if (i !== dragIndex && lefts[i] + widths[i] / 2 < center) index++;
  }
  return index;
}

/** A copy of `items` with the item at `from` moved to `to`; unchanged when either is out of range. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const result = [...items];
  if (from < 0 || from >= items.length || to < 0 || to >= items.length) return result;
  const [item] = result.splice(from, 1);
  result.splice(to, 0, item);
  return result;
}

/**
 * A pick-up released over its own pocket without moving is a long-press, not a swap. The pager's
 * pan gesture claims every hold after 350 ms, so Pressable.onLongPress (500 ms) never fires.
 */
export function isHoldRelease(sourceSlotId: string, targetSlotId: string | null): boolean {
  return targetSlotId === sourceSlotId;
}
