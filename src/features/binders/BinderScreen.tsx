import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { eq } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  cancelAnimation,
  Easing,
  runOnJS,
  useFrameCallback,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { addPages, touchBinder } from '../../db/binders';
import { db } from '../../db/client';
import { binders } from '../../db/schema';
import { autoOrganize, organizePageGrowth } from '../../db/organize';
import type { SortStrategy } from '../../db/schema';
import { deletePage, movePage, pageCardCount } from '../../db/pageService';
import { clearSlot, mergeSlotVariant, swapSlotContents } from '../../db/slots';
import {
  countStackOff,
  countStackOn,
  stackVariants,
  unstackVariants,
} from '../../db/stackingService';
import { edgeDirection, pocketAt } from '../../lib/binder/dnd';
import type { GridGeometry } from '../../lib/binder/dnd';
import { deletePageMessage } from '../../lib/binder/pageOps';
import { resolveDrop } from '../../lib/binder/stacking';
import { errorSummary } from '../../lib/errorSummary';
import { isUserFacingError } from '../../lib/userFacingError';
import type { RootStackParamList } from '../../navigation/types';
import { TemplateBinderView } from '../template/TemplateBinderView';
import { DragOverlay } from './DragOverlay';
import { exportPageAsPng } from './exportPage';
import { MovePageModal } from './MovePageModal';
import { PageGrid } from './PageGrid';
import { OptionSheet } from '../checklist/OptionSheet';
import type { SheetSpec } from '../checklist/OptionSheet';
import { ColourStatusLine } from '../colour/ColourStatusLine';
import { buildColourGroupSheet, colourGroupEntryLabel } from '../colour/colourGroupMenu';
import { PageTurnOverlay } from './PageTurnOverlay';
import { GRID_GAP, PAGE_PADDING, pocketSize } from './spreadLayout';
import { ShuffleOverlay } from './ShuffleOverlay';
import { STRATEGY_LABELS } from './strategyLabels';
import { useBinderSpread } from './useBinderSpread';
import type { PageVM, PocketVM } from './useBinderSpread';

/**
 * Count for the confirm dialog, or null when the read failed. A failure must
 * not read as 0, which would apply the change without asking.
 */
function readStackCount(count: () => number): number | null {
  try {
    return count();
  } catch (e) {
    console.warn('[stacking] count failed', errorSummary(e));
    // Distinct from the write failure so a report says which stage broke.
    Alert.alert('Stacking not changed', "Couldn't check your pockets. Nothing was changed.");
    return null;
  }
}

/**
 * Each write sets the stacking setting and rearranges pockets in one
 * transaction, so on failure neither changes.
 */
function applyStackChange(apply: () => number): void {
  try {
    apply();
  } catch (e) {
    console.warn('[stacking] change failed', errorSummary(e));
    Alert.alert('Stacking not changed', 'Something went wrong. Your pockets were not changed.');
  }
}

/**
 * The stacking switch. When pockets would move, the change waits for the
 * user's confirmation; Cancel leaves the setting and the pockets as they were.
 * The switch only ever shows the stored value (see the stacking row).
 */
function requestStackingChange(binderId: string, stacking: boolean): void {
  if (stacking) {
    const freed = readStackCount(() => countStackOn(db, binderId));
    if (freed === null) return;
    if (freed === 0) {
      applyStackChange(() => stackVariants(db, binderId));
      return;
    }
    Alert.alert(
      'Stack variants?',
      `${freed} pocket${freed === 1 ? ' holds' : 's hold'} another variant of a card already in this binder. They'll move into that card's first pocket and show as badges. Those variants are marked as owned.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Stack them', onPress: () => applyStackChange(() => stackVariants(db, binderId)) },
      ],
    );
  } else {
    const splits = readStackCount(() => countStackOff(db, binderId));
    if (splits === null) return;
    if (splits === 0) {
      applyStackChange(() => unstackVariants(db, binderId));
      return;
    }
    Alert.alert(
      'Give variants their own pockets?',
      `${splits} variant${splits === 1 ? '' : 's'} will get their own pocket${splits === 1 ? '' : 's'} (pages are added if needed).`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Split', onPress: () => applyStackChange(() => unstackVariants(db, binderId)) },
      ],
    );
  }
}

type Props = NativeStackScreenProps<RootStackParamList, 'Binder'>;

const LONG_PRESS_MS = 350;
const EDGE_WIDTH = 44;
const EDGE_DWELL_MS = 450;
const EDGE_COOLDOWN_MS = 650;
/** The shuffle is the loading state; keep it visible at least this long. */
const SHUFFLE_MIN_MS = 1200;

/**
 * Template binders get their own screen: they show owned state rather than placed cards, so
 * none of the collection binder's editing paths below apply to them.
 */
export function BinderScreen(props: Props) {
  const { binderId } = props.route.params;
  const { data } = useLiveQuery(
    db.select({ kind: binders.kind }).from(binders).where(eq(binders.id, binderId)),
    [binderId],
  );
  const kind = data?.[0]?.kind;
  if (kind === 'template') return <TemplateBinderView {...props} />;
  if (kind === 'collection') return <CollectionBinderScreen {...props} />;
  return <View style={styles.container} />;
}

function CollectionBinderScreen({ route, navigation }: Props) {
  const { binderId } = route.params;
  const { binder, pages } = useBinderSpread(binderId);
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [currentPage, setCurrentPage] = useState(0);
  const [dragging, setDragging] = useState<PocketVM | null>(null);
  const [moveSource, setMoveSource] = useState<PocketVM | null>(null);
  const [sheet, setSheet] = useState<SheetSpec | null>(null);
  const [organizing, setOrganizing] = useState(false);
  // 1-based number of the page the Move page modal is open for; null = closed.
  const [movingPageNumber, setMovingPageNumber] = useState<number | null>(null);
  const organizingRef = useRef(false);

  const listRef = useRef<FlatList<PageVM>>(null);
  const pagerRef = useRef<View>(null);
  const geometryRef = useRef<GridGeometry | null>(null);
  const currentPageRef = useRef(0);
  /** Target of an in-flight programmatic scroll; guards rapid taps. */
  const pendingTargetRef = useRef<number | null>(null);
  /**
   * Where to land once the live query delivers the page list that reflects a page
   * move or delete. `isReflected` tells the stale list from the new one.
   */
  const afterPageWriteRef = useRef<{ index: number; isReflected: (list: PageVM[]) => boolean } | null>(null);
  const pagesRef = useRef<PageVM[]>(pages);
  pagesRef.current = pages;
  const draggingRef = useRef<PocketVM | null>(null);

  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  const dragActive = useSharedValue(0);
  const edgeDir = useSharedValue(0);
  const edgeSince = useSharedValue(0);
  const turnProgress = useSharedValue(0);
  const turnDirection = useSharedValue(1);
  const shuffleActive = useSharedValue(0);
  const shuffleProgress = useSharedValue(0);
  const [pagerHeight, setPagerHeight] = useState(0);

  const endShuffle = useCallback(
    (startedAt: number, success: boolean) => {
      const remaining = Math.max(0, SHUFFLE_MIN_MS - (Date.now() - startedAt));
      setTimeout(() => {
        shuffleActive.value = withTiming(0, { duration: 250 });
        if (success) {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        }
        // Unmount only after the fade-out completes.
        setTimeout(() => {
          cancelAnimation(shuffleProgress);
          organizingRef.current = false;
          setOrganizing(false);
        }, 300);
      }, remaining);
    },
    [shuffleActive, shuffleProgress],
  );

  const runOrganize = useCallback(
    (strategy: SortStrategy) => {
      if (organizingRef.current) return;
      // Shuffle starts on the tap — it IS the loading state; planning and
      // the growth check happen underneath it.
      organizingRef.current = true;
      setOrganizing(true);
      shuffleProgress.value = 0;
      shuffleProgress.value = withRepeat(
        withTiming(1, { duration: 1100, easing: Easing.linear }),
        -1,
      );
      shuffleActive.value = withTiming(1, { duration: 150 });
      const started = Date.now();

      void (async () => {
        // expo-sqlite executes synchronously on the JS thread, so without
        // a real yield the whole plan+organize chain would run before
        // React can even mount the overlay (microtasks beat commits).
        // One frame's pause lets the shuffle appear and start looping on
        // the UI thread, where the busy JS thread can't stall it.
        await new Promise<void>((resolve) => setTimeout(resolve, 80));
        // Per-set and per-category page breaks can grow the binder a lot;
        // confirm before adding a noticeable number of pages.
        const growth = await organizePageGrowth(db, binderId, strategy).catch(() => 0);
        if (growth > 3) {
          shuffleActive.value = withTiming(0, { duration: 150 });
          const proceed = await new Promise<boolean>((resolve) => {
            Alert.alert(
              'Grow binder?',
              `This layout needs ${growth} new pages.`,
              [
                { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
                { text: `Add ${growth} pages`, onPress: () => resolve(true) },
              ],
              { cancelable: true, onDismiss: () => resolve(false) },
            );
          });
          if (!proceed) {
            endShuffle(0, false); // fade already done; just clean up
            return;
          }
          shuffleActive.value = withTiming(1, { duration: 150 });
        }
        try {
          await autoOrganize(db, binderId, strategy);
          // Reveal from the first page so the user can flip through.
          currentPageRef.current = 0;
          pendingTargetRef.current = null;
          setCurrentPage(0);
          listRef.current?.scrollToOffset({ offset: 0, animated: false });
          endShuffle(started, true);
        } catch {
          endShuffle(started, false);
        }
      })();
    },
    [binderId, shuffleActive, shuffleProgress, endShuffle],
  );

  const pickStrategy = useCallback(() => {
    Alert.alert('Organize by', undefined, [
      ...STRATEGY_LABELS.map(([strategy, label]) => ({
        text: label,
        onPress: () => runOrganize(strategy),
      })),
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  }, [runOrganize]);

  const exportPage = useCallback(() => exportPageAsPng(pagerRef), []);

  const sortStrategy = binder?.sortStrategy ?? 'custom';

  useLayoutEffect(() => {
    navigation.setOptions({
      title: binder?.name ?? 'Binder',
      headerRight: () => (
        <View style={styles.headerRow}>
          <Pressable
            onPress={() => navigation.navigate('BinderStats', { binderId })}
            hitSlop={12}
          >
            <Text style={styles.headerBtn}>％</Text>
          </Pressable>
          <Pressable
            // 1-tap reorganize with the binder's strategy; long-press
            // (or tap while still 'custom') picks a strategy first.
            onPress={() =>
              sortStrategy === 'custom' ? pickStrategy() : runOrganize(sortStrategy)
            }
            onLongPress={pickStrategy}
            hitSlop={12}
            disabled={organizing}
          >
            <Text style={[styles.headerBtn, organizing && styles.headerBtnOff]}>⇅</Text>
          </Pressable>
          <Pressable onPress={() => void addPages(db, binderId)} hitSlop={12}>
            <Text style={styles.addPage}>＋ page</Text>
          </Pressable>
        </View>
      ),
    });
  }, [navigation, binder?.name, binderId, sortStrategy, organizing, pickStrategy, runOrganize]);

  const layout = binder?.layout ?? '3x3';
  const { rows, cols, pocketWidth, pocketHeight } = pocketSize(layout, windowWidth, windowHeight);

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
  }, [cols, rows, pocketWidth, pocketHeight]);

  const goToPage = useCallback(
    (index: number) => {
      const clamped = Math.max(0, Math.min(index, pagesRef.current.length - 1));
      if (clamped === currentPageRef.current) return;
      turnDirection.value = clamped > currentPageRef.current ? 1 : -1;
      turnProgress.value = 0;
      turnProgress.value = withTiming(1, { duration: 380 });
      currentPageRef.current = clamped;
      pendingTargetRef.current = clamped;
      setCurrentPage(clamped);
      listRef.current?.scrollToIndex({ index: clamped, animated: true });
      void Haptics.selectionAsync();
    },
    [turnDirection, turnProgress],
  );

  const flipPage = useCallback(
    (dir: number) => goToPage(currentPageRef.current + dir),
    [goToPage],
  );

  const stackingRef = useRef(false);
  stackingRef.current = binder?.variantStacking ?? false;

  const finishSwap = useCallback(
    (source: PocketVM, target: PocketVM) => {
      if (target.slot.id === source.slot.id) return;
      const drop = resolveDrop({
        stacking: stackingRef.current,
        source: source.slot,
        target: target.slot,
      });
      try {
        if (drop === 'merge') {
          mergeSlotVariant(db, source.slot);
        } else {
          swapSlotContents(db, source.slot, target.slot);
        }
      } catch (e) {
        console.warn('[dnd] drop failed', errorSummary(e));
        Alert.alert('Card not moved', 'Something went wrong. Your pockets were not changed.');
        return;
      }
      void touchBinder(db, binderId);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    },
    [binderId],
  );

  const beginDrag = useCallback(
    (x: number, y: number) => {
      const geom = geometryRef.current;
      if (!geom) return;
      const idx = pocketAt(geom, x, y);
      if (idx == null) return;
      const pocket = pagesRef.current[currentPageRef.current]?.pockets[idx];
      if (!pocket || pocket.slot.cardId == null) return;
      draggingRef.current = pocket;
      setDragging(pocket);
      dragActive.value = 1;
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    },
    [dragActive],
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
        if (target) finishSwap(source, target);
      }
      draggingRef.current = null;
      setDragging(null);
      dragActive.value = 0;
    },
    [finishSwap, dragActive],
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

  // Pages arrive through a live query after the write commits, so navigating right after
  // the write would scroll a stale list. Wait for the list that shows the change.
  useEffect(() => {
    const pending = afterPageWriteRef.current;
    if (!pending || !pending.isReflected(pages)) return;
    afterPageWriteRef.current = null;
    const index = Math.max(0, Math.min(pending.index, pages.length - 1));
    currentPageRef.current = index;
    pendingTargetRef.current = null;
    setCurrentPage(index);
    listRef.current?.scrollToIndex({ index, animated: false });
  }, [pages]);

  if (!binder) return <View style={styles.container} />;

  const executeMoveTo = (target: PocketVM) => {
    const source = moveSource;
    setMoveSource(null);
    if (source) finishSwap(source, target);
  };

  const touch = () => void touchBinder(db, binderId);

  const pageToolFailed = (e: unknown) => {
    if (!isUserFacingError(e)) console.warn('[pages] page change failed', errorSummary(e));
    Alert.alert('Page not changed', isUserFacingError(e) ? e.message : undefined);
  };

  const runDeletePage = async (pageIndex: number) => {
    const page = pagesRef.current[pageIndex];
    if (!page) return;
    const deletedId = page.pageId;
    try {
      afterPageWriteRef.current = {
        index: pageIndex,
        isReflected: (list) => !list.some((p) => p.pageId === deletedId),
      };
      await deletePage(db, binderId, deletedId);
    } catch (e) {
      afterPageWriteRef.current = null;
      pageToolFailed(e);
    }
  };

  const confirmDeletePage = (pageIndex: number) => {
    const page = pagesRef.current[pageIndex];
    if (!page) return;
    let cardCount = 0;
    try {
      cardCount = pageCardCount(db, page.pageId);
    } catch (e) {
      pageToolFailed(e);
      return;
    }
    if (cardCount === 0) {
      void runDeletePage(pageIndex);
      return;
    }
    Alert.alert(`Delete page ${pageIndex + 1}?`, deletePageMessage(pageIndex + 1, cardCount), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void runDeletePage(pageIndex) },
    ]);
  };

  const runMovePage = async (fromIndex: number, toIndex: number) => {
    const movedId = pagesRef.current[fromIndex]?.pageId;
    if (!movedId) return;
    try {
      afterPageWriteRef.current = {
        index: toIndex,
        isReflected: (list) => list[toIndex]?.pageId === movedId,
      };
      await movePage(db, binderId, fromIndex, toIndex);
    } catch (e) {
      afterPageWriteRef.current = null;
      pageToolFailed(e);
    }
  };

  const pageMenu = () => {
    const pageIndex = Math.min(currentPageRef.current, pages.length - 1);
    const buttons = [
      { text: 'Move page…', onPress: () => setMovingPageNumber(pageIndex + 1) },
      // A binder keeps at least one page, so the option is only offered with two or more.
      ...(pages.length > 1
        ? [{ text: 'Delete page…', style: 'destructive' as const, onPress: () => confirmDeletePage(pageIndex) }]
        : []),
      { text: 'Cancel', style: 'cancel' as const },
    ];
    Alert.alert(`Page ${pageIndex + 1}`, undefined, buttons);
  };

  const pocketMenu = (pocket: PocketVM) => {
    const cardId = pocket.slot.cardId;
    // Empty pockets have no menu: tap goes to the picker, and a long-press would only offer Cancel.
    if (cardId == null) return;
    // OptionSheet, not Alert: Android drops alert buttons past the third.
    setSheet({
      title: pocket.cardName ?? 'Pocket',
      options: [
        { label: 'Move (tap a pocket)', onPress: () => setMoveSource(pocket) },
        {
          label: colourGroupEntryLabel(db, cardId),
          // OptionSheet calls onClose() then this; React batches both, so the second sheet wins.
          onPress: () => setSheet(buildColourGroupSheet(db, cardId)),
        },
        {
          label: 'Clear pocket',
          destructive: true,
          onPress: () => void clearSlot(db, pocket.slot.id).then(touch),
        },
      ],
    });
  };

  const onPocketPress = (pocket: PocketVM) => {
    if (moveSource) {
      executeMoveTo(pocket);
      return;
    }
    if (pocket.slot.cardId == null) {
      navigation.navigate('PickerSets', { binderId, slotId: pocket.slot.id });
      return;
    }
    pocketMenu(pocket);
  };

  return (
    <View style={styles.container}>
      {moveSource && (
        <View style={styles.moveBanner}>
          <Text style={styles.moveText} numberOfLines={1}>
            Moving {moveSource.cardName ?? 'card'} — tap a pocket
          </Text>
          <Pressable onPress={() => setMoveSource(null)} hitSlop={8}>
            <Text style={styles.moveCancel}>Cancel</Text>
          </Pressable>
        </View>
      )}

      <View
        ref={pagerRef}
        // PNG export captures this view natively. It's layout-only, so the
        // New Architecture would flatten it away ("No view found with
        // reactTag") unless told to keep it.
        collapsable={false}
        style={styles.pager}
        onLayout={(e) => {
          setPagerHeight(e.nativeEvent.layout.height);
          measureGeometry();
        }}
      >
        <GestureDetector gesture={panGesture}>
          <FlatList
            ref={listRef}
            data={pages}
            horizontal
            pagingEnabled
            scrollEnabled={dragging === null}
            showsHorizontalScrollIndicator={false}
            keyExtractor={(p) => p.pageId}
            getItemLayout={(_, index) => ({
              length: windowWidth,
              offset: windowWidth * index,
              index,
            })}
            onScrollBeginDrag={() => {
              // Finger takes over: any programmatic target is void.
              pendingTargetRef.current = null;
            }}
            onMomentumScrollEnd={(e) => {
              const index = Math.round(e.nativeEvent.contentOffset.x / windowWidth);
              // Interrupted programmatic scrolls report intermediate
              // offsets; don't let them drag the page tracker backwards.
              if (pendingTargetRef.current !== null) {
                if (index !== pendingTargetRef.current) return;
                pendingTargetRef.current = null;
              }
              currentPageRef.current = index;
              setCurrentPage(index);
            }}
            renderItem={({ item }) => (
              <View style={[styles.pageContainer, { width: windowWidth }]}>
                <PageGrid
                  layout={layout}
                  pockets={item.pockets}
                  pocketWidth={pocketWidth}
                  gap={GRID_GAP}
                  hiddenSlotId={dragging?.slot.id ?? null}
                  highlightSlotId={moveSource?.slot.id ?? null}
                  onPocketPress={onPocketPress}
                  onPocketLongPress={pocketMenu}
                />
              </View>
            )}
          />
        </GestureDetector>
        {pagerHeight > 0 && (
          <PageTurnOverlay
            progress={turnProgress}
            direction={turnDirection}
            width={windowWidth}
            height={pagerHeight}
          />
        )}
        {pagerHeight > 0 && organizing && (
          <ShuffleOverlay
            active={shuffleActive}
            progress={shuffleProgress}
            width={windowWidth}
            height={pagerHeight}
          />
        )}
      </View>

      <ColourStatusLine />
      <View style={styles.footer}>
        <View style={styles.pageNav}>
          <Pressable
            hitSlop={12}
            onPress={() => void exportPage()}
          >
            <Text style={styles.shareBtn}>⇪</Text>
          </Pressable>
          <Pressable
            onPress={() => goToPage(currentPageRef.current - 1)}
            hitSlop={12}
            disabled={currentPage === 0}
          >
            <Text style={[styles.pageArrow, currentPage === 0 && styles.pageArrowOff]}>
              ‹
            </Text>
          </Pressable>
          <Pressable onPress={pageMenu} hitSlop={8} accessibilityRole="button" accessibilityLabel="Page tools">
            <Text style={styles.pageIndicator}>
              Page {Math.min(currentPage + 1, pages.length)} / {pages.length}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => goToPage(currentPageRef.current + 1)}
            hitSlop={12}
            disabled={currentPage >= pages.length - 1}
          >
            <Text
              style={[
                styles.pageArrow,
                currentPage >= pages.length - 1 && styles.pageArrowOff,
              ]}
            >
              ›
            </Text>
          </Pressable>
        </View>
        <View style={styles.stackingRow}>
          <Text style={styles.stackingLabel}>Stack variants</Text>
          {/* The Switch takes no touches itself: a native switch flips on tap before
              the confirm dialog, then springs back on Cancel. The row handles the
              tap, so the switch moves only once the setting is saved. */}
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel="Stack variants"
            accessibilityState={{ checked: binder.variantStacking }}
            onPress={() => requestStackingChange(binderId, !binder.variantStacking)}
            hitSlop={8}
          >
            <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
              <Switch value={binder.variantStacking} />
            </View>
          </Pressable>
        </View>
      </View>

      {dragging && (
        <DragOverlay
          imageUri={dragging.imageSmallUri ?? dragging.imageLargeUri}
          name={dragging.cardName}
          number={dragging.cardNumber}
          width={pocketWidth}
          height={pocketHeight}
          dragX={dragX}
          dragY={dragY}
          active={dragActive}
        />
      )}

      <OptionSheet sheet={sheet} onClose={() => setSheet(null)} />
      <MovePageModal
        visible={movingPageNumber !== null}
        pageNumber={movingPageNumber ?? 1}
        pageCount={pages.length}
        onMove={(toNumber) => {
          const fromNumber = movingPageNumber;
          setMovingPageNumber(null);
          if (fromNumber !== null) void runMovePage(fromNumber - 1, toNumber - 1);
        }}
        onCancel={() => setMovingPageNumber(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#eceff1' },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  headerBtn: { color: '#e3350d', fontSize: 18, fontWeight: '600' },
  headerBtnOff: { color: '#cfd8dc' },
  addPage: { color: '#e3350d', fontSize: 15, fontWeight: '600' },
  pager: { flex: 1 },
  pageContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: PAGE_PADDING,
  },
  footer: { alignItems: 'center', paddingBottom: 16, gap: 8 },
  pageNav: { flexDirection: 'row', alignItems: 'center', gap: 20 },
  shareBtn: { fontSize: 18, color: '#78909c' },
  pageArrow: { fontSize: 26, color: '#e3350d', lineHeight: 28 },
  pageArrowOff: { color: '#cfd8dc' },
  pageIndicator: { color: '#78909c', fontSize: 13 },
  stackingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stackingLabel: { color: '#546e7a', fontSize: 13 },
  moveBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#fff8e1',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  moveText: { flex: 1, color: '#8d6e63', fontSize: 13 },
  moveCancel: { color: '#e3350d', fontWeight: '600', fontSize: 13 },
});
