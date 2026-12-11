import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSharedValue, withTiming } from 'react-native-reanimated';

import { db } from '../../db/client';
import {
  acknowledgePending,
  acknowledgePocket,
  flipPocketOwned,
  undoPocketToggle,
  type PocketToggleUndo,
  type TemplateState,
} from '../../db/templateService';
import { loadCardsWithSets } from '../../db/templateSetupService';
import { layoutSpec } from '../../lib/binder/layout';
import { errorSummary } from '../../lib/errorSummary';
import { pendingEntryText } from '../../lib/template/ownership';
import { pocketTapAction, toggleToastText } from '../../lib/template/pocketView';
import type { RootStackParamList } from '../../navigation/types';
import { exportPageAsPng } from '../binders/exportPage';
import { PageGrid } from '../binders/PageGrid';
import { PageTurnOverlay } from '../binders/PageTurnOverlay';
import { GRID_GAP, PAGE_PADDING, pocketSize } from '../binders/spreadLayout';
import { variantLabel } from '../cards/variantLabels';
import { OptionSheet, type SheetSpec } from '../checklist/OptionSheet';
import { PendingSheet } from './PendingSheet';
import { showFailure } from './showFailure';
import { UndoToast, type ToastSpec } from './UndoToast';
import {
  useTemplateSpread,
  type TemplatePageVM,
  type TemplatePocketVM,
} from './useTemplateSpread';

type Props = NativeStackScreenProps<RootStackParamList, 'Binder'>;

const GENERIC_FAILURE = 'Something went wrong. Please try again.';

/**
 * A template binder: pockets show what the collection owns. Tapping a pocket toggles owned;
 * there is no drag & drop, placing, moving, clearing, page adding or organizing here.
 */
export function TemplateBinderView({ route, navigation }: Props) {
  const { binderId, restoreOrder } = route.params;
  const [currentPage, setCurrentPage] = useState(0);
  const { state, pages, loadFailed, reload, cardInfo, owned } = useTemplateSpread(
    binderId,
    currentPage,
  );
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

  const [pendingLines, setPendingLines] = useState<string[] | null>(null);
  /** What to do once the pending list is acknowledged (Restore order waits on it). */
  const afterPendingRef = useRef<(() => void) | null>(null);
  const [sheet, setSheet] = useState<SheetSpec | null>(null);
  const [toast, setToast] = useState<ToastSpec | null>(null);
  const toastIdRef = useRef(0);
  /** Serializes ownership writes (toggles and Undo) so they apply in tap order. */
  const writingRef = useRef(false);
  /** Dex pocket whose SpeciesCards screen is open; acknowledged when the binder regains focus. */
  const speciesSlotRef = useRef<string | null>(null);

  const listRef = useRef<FlatList<TemplatePageVM>>(null);
  const pagerRef = useRef<View>(null);
  const currentPageRef = useRef(0);
  /** Target of an in-flight programmatic scroll; guards rapid taps. */
  const pendingTargetRef = useRef<number | null>(null);
  const pageCountRef = useRef(0);
  pageCountRef.current = pages.length;
  const turnProgress = useSharedValue(0);
  const turnDirection = useSharedValue(1);
  const [pagerHeight, setPagerHeight] = useState(0);

  const goToRestoreOrder = useCallback(
    () => navigation.navigate('ResortMoves', { binderId, template: true }),
    [navigation, binderId],
  );

  const showPending = useCallback(
    async (next: TemplateState, then: (() => void) | null) => {
      const ids = new Set<string>();
      for (const entry of next.pending) {
        ids.add(entry.cardId);
        if (entry.kind === 'swap') ids.add(entry.previousCardId);
      }
      let names = new Map<string, string>();
      try {
        const loaded = await loadCardsWithSets(db, [...ids]);
        names = new Map([...loaded.cards].map(([id, card]) => [id, card.name]));
      } catch (e) {
        // The list still reads with card ids in place of names.
        console.warn('[template] pending names failed', errorSummary(e));
      }
      const { slotsPerPage } = layoutSpec(next.binder.layout);
      afterPendingRef.current = then;
      setPendingLines(
        next.pending.map((entry) =>
          pendingEntryText(entry, (id) => names.get(id) ?? id, slotsPerPage),
        ),
      );
    },
    [],
  );

  // A ref, so clearing the param below doesn't re-run the focus effect and drop the continuation.
  const restoreOrderRef = useRef(restoreOrder === true);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      const speciesSlot = speciesSlotRef.current;
      speciesSlotRef.current = null;
      // Ticks made from this binder's own pocket never go in its list (spec goal 6). Done here
      // rather than as SpeciesCards closes, so it is finished before the list is read.
      const acknowledged = speciesSlot
        ? acknowledgePocket(db, speciesSlot).catch((e: unknown) =>
            console.warn('[template] pocket acknowledge failed', errorSummary(e)),
          )
        : Promise.resolve();
      void acknowledged.then(reload).then((next) => {
        if (!active || !next) return;
        const wantsRestore = restoreOrderRef.current;
        if (wantsRestore) {
          restoreOrderRef.current = false;
          navigation.setParams({ restoreOrder: undefined });
        }
        if (next.pending.length > 0) {
          void showPending(next, wantsRestore ? goToRestoreOrder : null);
        } else if (wantsRestore) {
          goToRestoreOrder();
        }
      });
      return () => {
        active = false;
      };
    }, [reload, showPending, navigation, goToRestoreOrder]),
  );

  const acknowledge = useCallback(async () => {
    const then = afterPendingRef.current;
    afterPendingRef.current = null;
    setPendingLines(null);
    try {
      await acknowledgePending(db, binderId);
    } catch (e) {
      showFailure('acknowledge failed', 'Could not save', e, GENERIC_FAILURE);
      return;
    }
    await reload();
    then?.();
  }, [binderId, reload]);

  const requestRestoreOrder = useCallback(async () => {
    // Re-read so the check sees changes made since the binder opened.
    const next = await reload();
    if (!next) return;
    if (next.pending.length > 0) {
      await showPending(next, goToRestoreOrder);
      return;
    }
    goToRestoreOrder();
  }, [reload, showPending, goToRestoreOrder]);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: state?.binder.name ?? 'Binder',
      headerRight: () => (
        <View style={styles.headerRow}>
          <Pressable
            onPress={() => navigation.navigate('BinderStats', { binderId })}
            hitSlop={12}
          >
            <Text style={styles.headerBtn}>％</Text>
          </Pressable>
          <Pressable onPress={() => void requestRestoreOrder()} hitSlop={12}>
            <Text style={styles.headerText}>Restore order</Text>
          </Pressable>
        </View>
      ),
    });
  }, [navigation, state?.binder.name, binderId, requestRestoreOrder]);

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

  const runUndo = useCallback(async (undo: PocketToggleUndo) => {
    if (writingRef.current) return;
    writingRef.current = true;
    try {
      await undoPocketToggle(db, undo);
    } catch (e) {
      showFailure('undo failed', 'Could not undo', e, GENERIC_FAILURE);
    } finally {
      writingRef.current = false;
    }
  }, []);

  const toggle = useCallback(
    async (pocket: TemplatePocketVM, cardId: string, variant: string) => {
      if (writingRef.current) return;
      writingRef.current = true;
      try {
        // The service reads owned state inside its transaction, so a fast second tap can't
        // act on this render's stale snapshot.
        const { owned: nowOwned, undo } = await flipPocketOwned(db, pocket.slot.id, cardId, variant);
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        const name = cardInfo.get(cardId)?.name ?? 'Card';
        toastIdRef.current += 1;
        setToast({
          id: toastIdRef.current,
          text: toggleToastText(name, nowOwned),
          onUndo: () => void runUndo(undo),
        });
      } catch (e) {
        showFailure('toggle failed', 'Could not update your collection', e, GENERIC_FAILURE);
      } finally {
        writingRef.current = false;
      }
    },
    [cardInfo, runUndo],
  );

  const onPocketPress = (pocket: TemplatePocketVM) => {
    // Until the card's details load, its variants are unknown, so the tap can't pick one.
    if (pocket.key.kind === 'card' && !cardInfo.has(pocket.key.cardId)) return;
    const action = pocketTapAction(pocket.key, pocket.cardVariants);
    switch (action.kind) {
      case 'none':
        return;
      case 'species':
        speciesSlotRef.current = pocket.slot.id;
        navigation.navigate('SpeciesCards', { binderId, slotId: pocket.slot.id });
        return;
      case 'toggle':
        void toggle(pocket, action.cardId, action.variant);
        return;
      case 'menu':
        setSheet({
          title: cardInfo.get(action.cardId)?.name ?? 'Card',
          message: 'Tick the versions you own',
          options: action.variants.map((variant) => ({
            label: `${owned.owns(action.cardId, variant) ? '✓ ' : ''}${variantLabel(variant)}`,
            onPress: () => void toggle(pocket, action.cardId, variant),
          })),
        });
        return;
    }
  };

  const hideToast = useCallback(() => setToast(null), []);

  if (!state) {
    return (
      <View style={[styles.container, styles.center]}>
        {loadFailed ? (
          <Text style={styles.failed}>Could not open this binder. Go back and try again.</Text>
        ) : (
          <ActivityIndicator />
        )}
      </View>
    );
  }

  const { pocketWidth } = pocketSize(state.binder.layout, windowWidth, windowHeight);

  return (
    <View style={styles.container}>
      <View
        ref={pagerRef}
        // PNG export captures this view natively; keep the New Architecture from flattening it.
        collapsable={false}
        style={styles.pager}
        onLayout={(e) => setPagerHeight(e.nativeEvent.layout.height)}
      >
        <FlatList
          ref={listRef}
          data={pages}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          keyExtractor={(p) => p.pageId}
          // Only the visible spread has view models, so render no further than that.
          windowSize={3}
          initialNumToRender={1}
          maxToRenderPerBatch={1}
          getItemLayout={(_, index) => ({
            length: windowWidth,
            offset: windowWidth * index,
            index,
          })}
          onScrollBeginDrag={() => {
            pendingTargetRef.current = null;
          }}
          onMomentumScrollEnd={(e) => {
            const index = Math.round(e.nativeEvent.contentOffset.x / windowWidth);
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
                layout={state.binder.layout}
                pockets={item.pockets}
                pocketWidth={pocketWidth}
                gap={GRID_GAP}
                onPocketPress={onPocketPress}
              />
            </View>
          )}
        />
        {pagerHeight > 0 && (
          <PageTurnOverlay
            progress={turnProgress}
            direction={turnDirection}
            width={windowWidth}
            height={pagerHeight}
          />
        )}
      </View>

      <View style={styles.footer}>
        <View style={styles.pageNav}>
          <Pressable hitSlop={12} onPress={() => void exportPageAsPng(pagerRef)}>
            <Text style={styles.shareBtn}>⇪</Text>
          </Pressable>
          <Pressable
            onPress={() => goToPage(currentPageRef.current - 1)}
            hitSlop={12}
            disabled={currentPage === 0}
          >
            <Text style={[styles.pageArrow, currentPage === 0 && styles.pageArrowOff]}>‹</Text>
          </Pressable>
          <Text style={styles.pageIndicator}>
            Page {Math.min(currentPage + 1, pages.length)} / {pages.length}
          </Text>
          <Pressable
            onPress={() => goToPage(currentPageRef.current + 1)}
            hitSlop={12}
            disabled={currentPage >= pages.length - 1}
          >
            <Text
              style={[styles.pageArrow, currentPage >= pages.length - 1 && styles.pageArrowOff]}
            >
              ›
            </Text>
          </Pressable>
        </View>
      </View>

      <UndoToast toast={toast} onHide={hideToast} />
      <OptionSheet sheet={sheet} onClose={() => setSheet(null)} />
      <PendingSheet
        lines={pendingLines}
        onDone={() => void acknowledge()}
        onClose={() => {
          afterPendingRef.current = null;
          setPendingLines(null);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#eceff1' },
  center: { alignItems: 'center', justifyContent: 'center', padding: 24 },
  failed: { color: '#546e7a', textAlign: 'center' },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  headerBtn: { color: '#e3350d', fontSize: 18, fontWeight: '600' },
  headerText: { color: '#e3350d', fontSize: 15, fontWeight: '600' },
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
});
