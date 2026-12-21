import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { useWindowDimensions } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import { runOnJS, useFrameCallback, useSharedValue } from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';

import { edgeDirection, isHoldRelease, pocketAt } from '../../lib/binder/dnd';
import type { GridGeometry } from '../../lib/binder/dnd';
import type { BinderPagerController } from './BinderPager';
import type { GridPocket } from './PageGrid';
import { GRID_GAP } from './spreadLayout';

const LONG_PRESS_MS = 350;
const EDGE_WIDTH = 44;
const EDGE_DWELL_MS = 450;
const EDGE_COOLDOWN_MS = 650;

export interface BinderDragOptions<P extends GridPocket> {
  /** Read at pick-up and drop, so a drag always sees the live page list. */
  pagesRef: RefObject<readonly { pockets: readonly P[] }[]>;
  currentPageRef: RefObject<number>;
  /** The pager view: the drag geometry is measured from it. */
  pagerRef: BinderPagerController<unknown>['pagerRef'];
  /** Turns one page forward (+1) or back (-1) when the finger dwells on a screen edge. */
  flipPage: (direction: number) => void;
  layoutGrid: { rows: number; cols: number; pocketWidth: number; pocketHeight: number };
  /** Whether a long-press on this pocket picks it up. */
  canDrag: (pocket: P) => boolean;
  /** The card was released over `target` (may be the source pocket itself). */
  onDrop: (source: P, target: P) => void;
  /**
   * The card was held and released over its own pocket. Templates use it to open the pocket menu,
   * because this gesture's 350 ms hold cancels the Pressable's own long-press.
   */
  onHoldRelease?: (pocket: P) => void;
}

export interface BinderDrag<P extends GridPocket> {
  /** Attach to the pager (`<BinderPager gesture>`). */
  panGesture: ReturnType<typeof Gesture.Pan>;
  /** The pocket being dragged; null when no drag is in progress. */
  dragging: P | null;
  dragX: SharedValue<number>;
  dragY: SharedValue<number>;
  /** 1 while a card is picked up (UI-thread copy of `dragging !== null`). */
  dragActive: SharedValue<number>;
  /** Call from the pager's layout: the grid origin is the same on every page. */
  measureGeometry: () => void;
}

/**
 * Long-press drag & drop of a card between pockets of the current page, with edge-dwell page
 * flips. Gesture tracking and the edge watcher run on the UI thread; pick-up, drop and cancel
 * hop to JS once each.
 */
export function useBinderDrag<P extends GridPocket>({
  pagesRef,
  currentPageRef,
  pagerRef,
  flipPage,
  layoutGrid,
  canDrag,
  onDrop,
  onHoldRelease,
}: BinderDragOptions<P>): BinderDrag<P> {
  const { width: windowWidth } = useWindowDimensions();
  const { rows, cols, pocketWidth, pocketHeight } = layoutGrid;
  const [dragging, setDragging] = useState<P | null>(null);

  const geometryRef = useRef<GridGeometry | null>(null);
  const draggingRef = useRef<P | null>(null);

  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  const dragActive = useSharedValue(0);
  const edgeDir = useSharedValue(0);
  const edgeSince = useSharedValue(0);

  /** Grid origin is identical on every page; measured from the pager. */
  const measureGeometry = useCallback(() => {
    pagerRef.current?.measureInWindow((x, y, w, h) => {
      const gridW = cols * pocketWidth + (cols - 1) * GRID_GAP;
      const gridH = rows * pocketHeight + (rows - 1) * GRID_GAP;
      geometryRef.current = {
        originX: x + (w - gridW) / 2,
        originY: y + (h - gridH) / 2,
        pocketWidth,
        pocketHeight,
        gap: GRID_GAP,
        rows,
        cols,
      };
    });
  }, [cols, rows, pocketWidth, pocketHeight, pagerRef]);

  const beginDrag = useCallback(
    (x: number, y: number) => {
      const geom = geometryRef.current;
      if (!geom) return;
      const idx = pocketAt(geom, x, y);
      if (idx == null) return;
      const pocket = pagesRef.current[currentPageRef.current]?.pockets[idx];
      if (!pocket || !canDrag(pocket)) return;
      draggingRef.current = pocket;
      setDragging(pocket);
      dragActive.value = 1;
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    },
    [dragActive, currentPageRef, pagesRef, canDrag],
  );

  const endDrag = useCallback(
    (x: number, y: number) => {
      const source = draggingRef.current;
      const geom = geometryRef.current;
      if (source && geom) {
        const idx = pocketAt(geom, x, y);
        const target =
          idx == null
            ? null
            : pagesRef.current[currentPageRef.current]?.pockets[idx];
        if (target && onHoldRelease && isHoldRelease(source.slot.id, target.slot.id)) {
          onHoldRelease(source);
        } else if (target) {
          onDrop(source, target);
        }
      }
      draggingRef.current = null;
      setDragging(null);
      dragActive.value = 0;
    },
    [onDrop, onHoldRelease, dragActive, currentPageRef, pagesRef],
  );

  const cancelDrag = useCallback(() => {
    if (draggingRef.current === null) return;
    draggingRef.current = null;
    setDragging(null);
    dragActive.value = 0;
  }, [dragActive]);

  const panGesture = Gesture.Pan()
    .activateAfterLongPress(LONG_PRESS_MS)
    .onStart((e) => {
      dragX.value = e.absoluteX;
      dragY.value = e.absoluteY;
      edgeDir.value = 0;
      edgeSince.value = 0;
      runOnJS(beginDrag)(e.absoluteX, e.absoluteY);
    })
    .onUpdate((e) => {
      dragX.value = e.absoluteX;
      dragY.value = e.absoluteY;
      // Track which edge (if any) the finger is on; the frame callback
      // below fires the flip so a *still* finger still triggers dwell.
      const dir = edgeDirection(e.absoluteX, windowWidth, EDGE_WIDTH);
      if (dir !== edgeDir.value) {
        edgeDir.value = dir;
        edgeSince.value = Date.now();
      }
    })
    .onEnd((e) => {
      runOnJS(endDrag)(e.absoluteX, e.absoluteY);
    })
    .onFinalize(() => {
      runOnJS(cancelDrag)();
    });

  // Edge-dwell watcher: checked every UI frame while dragging, so flips
  // fire on schedule even when the finger rests motionless on the edge.
  const edgeWatcher = useFrameCallback(() => {
    if (dragActive.value !== 1) return;
    const dir = edgeDir.value;
    if (dir === 0) return;
    const now = Date.now();
    if (now - edgeSince.value > EDGE_DWELL_MS) {
      edgeSince.value = now + EDGE_COOLDOWN_MS - EDGE_DWELL_MS;
      runOnJS(flipPage)(dir);
    }
  }, false);
  const edgeWatcherActive = dragging !== null;
  useEffect(() => {
    edgeWatcher.setActive(edgeWatcherActive);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edgeWatcherActive]);

  return { panGesture, dragging, dragX, dragY, dragActive, measureGeometry };
}
