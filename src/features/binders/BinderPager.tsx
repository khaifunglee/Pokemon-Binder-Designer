import * as Haptics from 'expo-haptics';
import { useCallback, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import type { HostInstance } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import type { Gesture } from 'react-native-gesture-handler';
import { useSharedValue, withTiming } from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { bottomSpacing } from '../../lib/bottomSpacing';
import { exportPageAsPng } from './exportPage';
import { PageTurnOverlay } from './PageTurnOverlay';
import { FOOTER_BOTTOM_PADDING, PAGE_PADDING } from './spreadLayout';

/** Pager state for one binder screen; pass it to `<BinderPager>`. */
export interface BinderPagerController<Page> {
  currentPage: number;
  /** Read by callbacks that must see the page without waiting for a render (drag, menus). */
  currentPageRef: RefObject<number>;
  pagerHeight: number;
  /** The pager view: the PNG export target and the drag geometry's frame. */
  pagerRef: RefObject<HostInstance | null>;
  /** Page turn with the page-turn animation and a haptic; clamped to the page list. */
  goToPage: (index: number) => void;
  /** Turns one page forward (+1) or back (-1): the drag edge auto-flip uses this. */
  flipBy: (direction: number) => void;
  /** Shows a page at once, with no page turn or haptic (after Apply, page move or delete). */
  jumpTo: (index: number) => void;
  // Internals for <BinderPager>.
  listRef: RefObject<FlatList<Page> | null>;
  pendingTargetRef: RefObject<number | null>;
  pageCountRef: RefObject<number>;
  turnProgress: SharedValue<number>;
  turnDirection: SharedValue<number>;
  setCurrentPage: (index: number) => void;
  setPagerHeight: (height: number) => void;
}

/**
 * The page index lives in the screen, not in `<BinderPager>`: a template binder needs the
 * current page before its pages exist, and the pager mounts only once the binder has loaded.
 */
export function useBinderPager<Page>(): BinderPagerController<Page> {
  const [currentPage, setCurrentPage] = useState(0);
  const [pagerHeight, setPagerHeight] = useState(0);
  const listRef = useRef<FlatList<Page>>(null);
  const pagerRef = useRef<HostInstance>(null);
  const currentPageRef = useRef(0);
  /** Target of an in-flight programmatic scroll; guards rapid taps. */
  const pendingTargetRef = useRef<number | null>(null);
  /** Kept current by `<BinderPager>` on every render. */
  const pageCountRef = useRef(0);
  const turnProgress = useSharedValue(0);
  const turnDirection = useSharedValue(1);

  const goToPage = useCallback(
    (index: number) => {
      const clamped = Math.max(0, Math.min(index, pageCountRef.current - 1));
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

  const flipBy = useCallback(
    (direction: number) => goToPage(currentPageRef.current + direction),
    [goToPage],
  );

  const jumpTo = useCallback((index: number) => {
    currentPageRef.current = index;
    pendingTargetRef.current = null;
    setCurrentPage(index);
    listRef.current?.scrollToIndex({ index, animated: false });
  }, []);

  return {
    currentPage,
    currentPageRef,
    pagerHeight,
    pagerRef,
    goToPage,
    flipBy,
    jumpTo,
    listRef,
    pendingTargetRef,
    pageCountRef,
    turnProgress,
    turnDirection,
    setCurrentPage,
    setPagerHeight,
  };
}

interface BinderPagerProps<Page extends { pageId: string }> {
  pager: BinderPagerController<Page>;
  pages: Page[];
  /** The page's grid; the pager centres it in a window-wide page. */
  renderPage: (page: Page) => ReactNode;
  /** Wraps the list, e.g. the collection binder's long-press drag. */
  gesture?: ReturnType<typeof Gesture.Pan>;
  scrollEnabled?: boolean;
  /** FlatList render window, for screens that build only the visible spread. */
  renderWindow?: { windowSize: number; initialNumToRender: number; maxToRenderPerBatch: number };
  /** Called after the pager height is stored on layout. */
  onPagerLayout?: () => void;
  /** Drawn over the pages, above the page-turn overlay. */
  pagerOverlay?: ReactNode;
  /** Between the pages and the footer. */
  belowPager?: ReactNode;
  /** Inside the footer, under the page nav. */
  footerExtra?: ReactNode;
  /** Makes "Page N / M" a button that opens the page tools. */
  onPageToolsPress?: () => void;
}

/**
 * The binder pager: swipe paging, the page-turn overlay and the page nav footer. Rendered as a
 * fragment so its views sit directly in the screen's column, as they did before it was shared.
 */
export function BinderPager<Page extends { pageId: string }>({
  pager,
  pages,
  renderPage,
  gesture,
  scrollEnabled,
  renderWindow,
  onPagerLayout,
  pagerOverlay,
  belowPager,
  footerExtra,
  onPageToolsPress,
}: BinderPagerProps<Page>) {
  const { width: windowWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const {
    currentPage,
    currentPageRef,
    pagerHeight,
    pagerRef,
    goToPage,
    listRef,
    pendingTargetRef,
    pageCountRef,
    turnProgress,
    turnDirection,
    setCurrentPage,
    setPagerHeight,
  } = pager;
  pageCountRef.current = pages.length;

  const list = (
    <FlatList
      ref={listRef}
      data={pages}
      horizontal
      pagingEnabled
      {...(scrollEnabled === undefined ? {} : { scrollEnabled })}
      showsHorizontalScrollIndicator={false}
      keyExtractor={(p) => p.pageId}
      {...renderWindow}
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
        <View style={[styles.pageContainer, { width: windowWidth }]}>{renderPage(item)}</View>
      )}
    />
  );

  const pageLabel = (
    <Text style={styles.pageIndicator}>
      Page {Math.min(currentPage + 1, pages.length)} / {pages.length}
    </Text>
  );

  return (
    <>
      <View
        ref={pagerRef}
        // PNG export captures this view natively. It's layout-only, so the
        // New Architecture would flatten it away ("No view found with
        // reactTag") unless told to keep it.
        collapsable={false}
        style={styles.pager}
        onLayout={(e) => {
          setPagerHeight(e.nativeEvent.layout.height);
          onPagerLayout?.();
        }}
      >
        {gesture ? <GestureDetector gesture={gesture}>{list}</GestureDetector> : list}
        {pagerHeight > 0 && (
          <PageTurnOverlay
            progress={turnProgress}
            direction={turnDirection}
            width={windowWidth}
            height={pagerHeight}
          />
        )}
        {pagerOverlay}
      </View>

      {belowPager}
      <View
        style={[styles.footer, { paddingBottom: bottomSpacing(FOOTER_BOTTOM_PADDING, insets.bottom) }]}
      >
        <View style={styles.pageNav}>
          <Pressable
            hitSlop={12}
            onPress={() => void exportPageAsPng(pagerRef)}
            accessibilityRole="button"
            accessibilityLabel="Share this page"
          >
            <Text style={styles.shareBtn}>⇪</Text>
          </Pressable>
          <Pressable
            onPress={() => goToPage(currentPageRef.current - 1)}
            hitSlop={12}
            disabled={currentPage === 0}
            accessibilityRole="button"
            accessibilityLabel="Previous page"
          >
            <Text style={[styles.pageArrow, currentPage === 0 && styles.pageArrowOff]}>‹</Text>
          </Pressable>
          {onPageToolsPress ? (
            <Pressable
              onPress={onPageToolsPress}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Page tools"
            >
              {pageLabel}
            </Pressable>
          ) : (
            pageLabel
          )}
          <Pressable
            onPress={() => goToPage(currentPageRef.current + 1)}
            hitSlop={12}
            disabled={currentPage >= pages.length - 1}
            accessibilityRole="button"
            accessibilityLabel="Next page"
          >
            <Text
              style={[styles.pageArrow, currentPage >= pages.length - 1 && styles.pageArrowOff]}
            >
              ›
            </Text>
          </Pressable>
        </View>
        {footerExtra}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  pager: { flex: 1 },
  pageContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: PAGE_PADDING,
  },
  footer: { alignItems: 'center', gap: 8 },
  pageNav: { flexDirection: 'row', alignItems: 'center', gap: 20 },
  shareBtn: { fontSize: 18, color: '#78909c' },
  pageArrow: { fontSize: 26, color: '#e3350d', lineHeight: 28 },
  pageArrowOff: { color: '#cfd8dc' },
  pageIndicator: { color: '#78909c', fontSize: 13 },
});
