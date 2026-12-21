import type { BinderLayout } from '../../db/schema';
import type { GridGeometry } from '../../lib/binder/dnd';
import { layoutSpec } from '../../lib/binder/layout';
import { CARD_ASPECT } from './PageGrid';

export const PAGE_PADDING = 16;
export const GRID_GAP = 6;

/** Largest card-shaped pocket that fits the layout in the window (shared by both binder kinds). */
export function pocketSize(
  layout: BinderLayout,
  windowWidth: number,
  windowHeight: number,
): { rows: number; cols: number; pocketWidth: number; pocketHeight: number } {
  const { rows, cols } = layoutSpec(layout);
  const availableWidth = windowWidth - PAGE_PADDING * 2 - GRID_GAP * (cols - 1);
  const availableHeight = windowHeight * 0.72 - GRID_GAP * (rows - 1);
  const pocketWidth = Math.floor(
    Math.min(availableWidth / cols, (availableHeight / rows) * CARD_ASPECT),
  );
  return { rows, cols, pocketWidth, pocketHeight: pocketWidth / CARD_ASPECT };
}

/**
 * The page grid's place inside the pager (the grid is centred in each page), for overlays
 * drawn in the pager's own coordinates.
 */
export function pagerGridGeometry(
  cols: number,
  rows: number,
  pocketWidth: number,
  pocketHeight: number,
  pagerWidth: number,
  pagerHeight: number,
): GridGeometry {
  const gridWidth = cols * pocketWidth + (cols - 1) * GRID_GAP;
  const gridHeight = rows * pocketHeight + (rows - 1) * GRID_GAP;
  return {
    originX: (pagerWidth - gridWidth) / 2,
    originY: (pagerHeight - gridHeight) / 2,
    pocketWidth,
    pocketHeight,
    gap: GRID_GAP,
    rows,
    cols,
  };
}
