import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { eq } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { addPages } from '../../db/binders';
import { db } from '../../db/client';
import { binders } from '../../db/schema';
import { deletePage, movePage, pageCardCount } from '../../db/pageService';
import { clearSlot, mergeSlotVariant, swapSlotContents } from '../../db/slots';
import {
  countStackOff,
  countStackOn,
  stackVariants,
  unstackVariants,
} from '../../db/stackingService';
import { findMoveSource, type MoveSource } from '../../lib/binder/moveSource';
import { deletePageMessage } from '../../lib/binder/pageOps';
import { resolveDrop } from '../../lib/binder/stacking';
import { errorSummary } from '../../lib/errorSummary';
import { isUserFacingError } from '../../lib/userFacingError';
import type { RootStackParamList } from '../../navigation/types';
import { alertFailure } from '../alerts';
import { TemplateBinderView } from '../template/TemplateBinderView';
import { CardMoveOverlay } from './CardMoveOverlay';
import { BinderPager, useBinderPager } from './BinderPager';
import { DragOverlay } from './DragOverlay';
import { MovePageModal } from './MovePageModal';
import { PageGrid } from './PageGrid';
import { OptionSheet } from '../checklist/OptionSheet';
import type { SheetSpec } from '../checklist/OptionSheet';
import { ColourStatusLine } from '../colour/ColourStatusLine';
import { buildColourGroupSheet, colourGroupEntryLabel } from '../colour/colourGroupMenu';
import { GRID_GAP, pagerGridGeometry, pocketSize } from './spreadLayout';
import { STRATEGY_LABELS } from './strategyLabels';
import { useBinderDrag } from './useBinderDrag';
import { useBinderSpread } from './useBinderSpread';
import type { PageVM, PocketVM } from './useBinderSpread';
import { useCardMovePlayback } from './useCardMovePlayback';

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
    alertFailure(
      '[stacking] change failed',
      'Stacking not changed',
      e,
      'Something went wrong. Your pockets were not changed.',
    );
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
  const { bottom: safeAreaBottom } = useSafeAreaInsets();
  const pager = useBinderPager<PageVM>();
  const { currentPageRef, pagerRef, pagerHeight, flipBy: flipPage, jumpTo } = pager;
  const [moveSource, setMoveSource] = useState<(MoveSource & { cardName: string | null }) | null>(
    null,
  );
  const [sheet, setSheet] = useState<SheetSpec | null>(null);
  // 1-based number of the page the Move page modal is open for; null = closed.
  const [movingPageNumber, setMovingPageNumber] = useState<number | null>(null);

  /**
   * Where to land once the live query delivers the page list that reflects a page
   * move or delete. `isReflected` tells the stale list from the new one.
   */
  const afterPageWriteRef = useRef<{ index: number; isReflected: (list: PageVM[]) => boolean } | null>(null);
  const pagesRef = useRef<PageVM[]>(pages);
  pagesRef.current = pages;

  const pickStrategy = useCallback(() => {
    // OptionSheet, not Alert: Android drops alert buttons past the third.
    setSheet({
      title: 'Organize by',
      options: STRATEGY_LABELS.map(([strategy, label]) => ({
        label,
        onPress: () =>
          navigation.navigate('OrganizePreview', {
            binderId,
            strategy,
            returnPage: Math.max(0, Math.min(currentPageRef.current, pagesRef.current.length - 1)),
          }),
      })),
    });
  }, [navigation, binderId, currentPageRef]);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: binder?.name ?? 'Binder',
      headerRight: () => (
        <View style={styles.headerRow}>
          <Pressable
            onPress={() => navigation.navigate('BinderStats', { binderId })}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Stats"
          >
            <Text style={styles.headerBtn}>％</Text>
          </Pressable>
          <Pressable
            // Tap and long-press both pick a sort, then show its preview before anything moves.
            onPress={pickStrategy}
            onLongPress={pickStrategy}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Organize by"
          >
            <Text style={styles.headerBtn}>⇅</Text>
          </Pressable>
          <Pressable
            onPress={() =>
              void addPages(db, binderId).catch((e: unknown) =>
                alertFailure('[pages] add failed', 'Page not added', e),
              )
            }
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Add page"
          >
            <Text style={styles.addPage}>＋ page</Text>
          </Pressable>
        </View>
      ),
    });
  }, [navigation, binder?.name, binderId, pickStrategy]);

  const layout = binder?.layout ?? '3x3';
  const { rows, cols, pocketWidth, pocketHeight } = pocketSize(
    layout,
    windowWidth,
    windowHeight,
    safeAreaBottom,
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
          mergeSlotVariant(db, source.slot, target.slot);
        } else {
          swapSlotContents(db, source.slot, target.slot);
        }
      } catch (e) {
        console.warn('[dnd] drop failed', errorSummary(e));
        Alert.alert(
          'Card not moved',
          isUserFacingError(e) ? e.message : 'Something went wrong. Your pockets were not changed.',
        );
        return;
      }
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    },
    [],
  );

  const canDragPocket = useCallback((pocket: PocketVM) => pocket.slot.cardId != null, []);

  const { panGesture, dragging, dragX, dragY, dragActive, measureGeometry } = useBinderDrag<PocketVM>({
    pagesRef,
    currentPageRef,
    pagerRef,
    flipPage,
    layoutGrid: { rows, cols, pocketWidth, pocketHeight },
    canDrag: canDragPocket,
    onDrop: finishSwap,
  });

  // Pages arrive through a live query after the write commits, so navigating right after
  // the write would scroll a stale list. Wait for the list that shows the change.
  useEffect(() => {
    const pending = afterPageWriteRef.current;
    if (!pending || !pending.isReflected(pages)) return;
    afterPageWriteRef.current = null;
    jumpTo(Math.max(0, Math.min(pending.index, pages.length - 1)));
  }, [pages, jumpTo]);

  // An applied re-sort sends its moves for the page the user was on; played once.
  const slotIdAt = useCallback(
    (page: number, index: number) => pagesRef.current[page]?.pockets[index]?.slot.id,
    [],
  );
  const cardMovePlayback = useCardMovePlayback({
    appliedMoves: route.params.appliedMoves,
    pagesRef,
    jumpTo,
    navigation,
    slotIdAt,
    pagerHeight,
  });
  const { cardMove, shown: cardMoveShown } = cardMovePlayback;
  const cardMoveHiddenSlotIds = cardMovePlayback.hiddenSlotIds;

  const draggingSlotId = dragging?.slot.id ?? null;
  const hiddenSlotIds = useMemo(() => {
    const ids = new Set<string>(cardMoveHiddenSlotIds);
    if (draggingSlotId !== null) ids.add(draggingSlotId);
    return ids;
  }, [cardMoveHiddenSlotIds, draggingSlotId]);

  if (!binder) return <View style={styles.container} />;

  const executeMoveTo = (target: PocketVM) => {
    const remembered = moveSource;
    setMoveSource(null);
    if (!remembered) return;
    const source = findMoveSource(pagesRef.current, remembered);
    if (!source) {
      Alert.alert('Card not moved', 'This binder changed. Pick the card again.');
      return;
    }
    finishSwap(source, target);
  };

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
        {
          label: 'Move (tap a pocket)',
          onPress: () =>
            setMoveSource({
              slotId: pocket.slot.id,
              cardId: pocket.slot.cardId,
              variant: pocket.slot.variant,
              cardName: pocket.cardName,
            }),
        },
        {
          label: colourGroupEntryLabel(db, cardId),
          // OptionSheet runs this after the first sheet has closed, so the second sheet opens cleanly.
          onPress: () => setSheet(buildColourGroupSheet(db, cardId)),
        },
        {
          label: 'Clear pocket',
          destructive: true,
          onPress: () =>
            void clearSlot(db, pocket.slot.id).catch((e: unknown) =>
              alertFailure('[pocket] clear failed', 'Pocket not cleared', e),
            ),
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

      <BinderPager
        pager={pager}
        pages={pages}
        gesture={panGesture}
        scrollEnabled={dragging === null && cardMove === null}
        onPagerLayout={measureGeometry}
        onPageToolsPress={pageMenu}
        renderPage={(page) => (
          <PageGrid
            layout={layout}
            pockets={page.pockets}
            pocketWidth={pocketWidth}
            gap={GRID_GAP}
            hiddenSlotIds={hiddenSlotIds}
            highlightSlotId={moveSource?.slotId ?? null}
            onPocketPress={onPocketPress}
            onPocketLongPress={pocketMenu}
          />
        )}
        pagerOverlay={
          cardMoveShown && cardMove && (
            <CardMoveOverlay
              moves={cardMove.moves}
              geometry={pagerGridGeometry(cols, rows, pocketWidth, pocketHeight, windowWidth, pagerHeight)}
              imageFor={cardMovePlayback.imageFor}
              onDone={cardMovePlayback.finish}
              playing={cardMove.playing}
            />
          )
        }
        belowPager={<ColourStatusLine binderId={binderId} />}
        footerExtra={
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
        }
      />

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
  addPage: { color: '#e3350d', fontSize: 15, fontWeight: '600' },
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
