import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { db } from '../../db/client';
import {
  acknowledgePending,
  acknowledgePocket,
  flipPocketOwned,
  removeTemplateExtra,
  swapTemplatePockets,
  undoPocketToggle,
  type PocketToggleUndo,
  type TemplateState,
} from '../../db/templateService';
import { loadCardsWithSets } from '../../db/templateSetupService';
import { layoutSpec } from '../../lib/binder/layout';
import { errorSummary } from '../../lib/errorSummary';
import { createSerialQueue } from '../../lib/serialQueue';
import { isFlexibleScope } from '../../lib/template/scope';
import { pendingEntryText } from '../../lib/template/ownership';
import { pocketTapAction, toggleToastText } from '../../lib/template/pocketView';
import type { RootStackParamList } from '../../navigation/types';
import { BinderPager, useBinderPager } from '../binders/BinderPager';
import { CardMoveOverlay } from '../binders/CardMoveOverlay';
import { DragOverlay } from '../binders/DragOverlay';
import { PageGrid } from '../binders/PageGrid';
import { GRID_GAP, pagerGridGeometry, pocketSize } from '../binders/spreadLayout';
import { strategyLabelsFor } from '../binders/strategyLabels';
import { useBinderDrag } from '../binders/useBinderDrag';
import { useCardMovePlayback } from '../binders/useCardMovePlayback';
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
const TEMPLATE_RENDER_WINDOW = { windowSize: 3, initialNumToRender: 1, maxToRenderPerBatch: 1 };

/**
 * A template binder: pockets show what the collection owns. Tapping a pocket toggles owned.
 * Set and Pokédex templates have no drag & drop, placing, clearing, page adding or organizing.
 * Artist and Pokémon templates (flexible scopes) can also be sorted, rearranged by drag & drop,
 * played back after a re-sort, and have hand-added cards added and removed.
 */
export function TemplateBinderView({ route, navigation }: Props) {
  const { binderId, restoreOrder } = route.params;
  const pager = useBinderPager<TemplatePageVM>();
  const { currentPageRef, pagerRef, pagerHeight, flipBy: flipPage, jumpTo } = pager;
  const { state, pages, loadFailed, reload, cardInfo, owned } = useTemplateSpread(
    binderId,
    pager.currentPage,
  );
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const { bottom: safeAreaBottom } = useSafeAreaInsets();
  // Decided once from the scope: set and Pokédex templates render and behave as before.
  const flexible = state ? isFlexibleScope(state.scope) : false;
  const pagesRef = useRef<TemplatePageVM[]>(pages);
  pagesRef.current = pages;
  const stateRef = useRef<TemplateState | null>(state);
  stateRef.current = state;

  const [pendingLines, setPendingLines] = useState<string[] | null>(null);
  /** What to do once the pending list is acknowledged (Restore order waits on it). */
  const afterPendingRef = useRef<(() => void) | null>(null);
  const [sheet, setSheet] = useState<SheetSpec | null>(null);
  const [toast, setToast] = useState<ToastSpec | null>(null);
  const toastIdRef = useRef(0);
  /** Ownership writes (toggles and Undo) queue up and apply in tap order; none are dropped. */
  const [enqueueWrite] = useState(() => createSerialQueue());
  /** Dex pocket whose SpeciesCards screen is open; acknowledged when the binder regains focus. */
  const speciesSlotRef = useRef<string | null>(null);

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
        if (!active) return;
        if (!next) {
          // A failed reload leaves the moves unresolvable; drop them so the next successful
          // focus doesn't replay a stale animation.
          if (appliedMovesRef.current) navigation.setParams({ appliedMoves: undefined });
          return;
        }
        // The state is fresh now, so a pending card-move animation can resolve its slots.
        if (appliedMovesRef.current) setMovesReady(true);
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

  const pickStrategy = useCallback(() => {
    // OptionSheet, not Alert: Android drops alert buttons past the third.
    setSheet({
      title: 'Organize by',
      options: strategyLabelsFor(true).map(([strategy, label]) => ({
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
      title: state?.binder.name ?? 'Binder',
      headerRight: () => (
        <View style={styles.headerRow}>
          <Pressable
            onPress={() => navigation.navigate('BinderStats', { binderId })}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Stats"
          >
            <Text style={styles.headerIcon}>％</Text>
          </Pressable>
          {flexible ? (
            <>
              <Pressable
                // Tap and long-press both pick a sort, then show its preview before anything moves.
                onPress={pickStrategy}
                onLongPress={pickStrategy}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Organize by"
              >
                <Text style={styles.headerIcon}>⇅</Text>
              </Pressable>
              <Pressable
                onPress={() => navigation.navigate('PickerSets', { binderId, addExtra: true })}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Add a card"
              >
                <Text style={styles.headerText}>＋ card</Text>
              </Pressable>
            </>
          ) : (
            <Pressable onPress={() => void requestRestoreOrder()} hitSlop={12}>
              <Text style={styles.headerText}>Restore order</Text>
            </Pressable>
          )}
        </View>
      ),
    });
  }, [navigation, state?.binder.name, requestRestoreOrder, binderId, flexible, pickStrategy]);

  const runUndo = useCallback(
    (undo: PocketToggleUndo) =>
      enqueueWrite(async () => {
        try {
          await undoPocketToggle(db, undo);
        } catch (e) {
          showFailure('undo failed', 'Could not undo', e, GENERIC_FAILURE);
        }
      }),
    [enqueueWrite],
  );

  const toggle = useCallback(
    (pocket: TemplatePocketVM, cardId: string, variant: string) =>
      enqueueWrite(async () => {
        try {
          // The service reads owned state inside its transaction, so a queued second tap
          // can't act on this render's stale snapshot.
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
        }
      }),
    [cardInfo, runUndo, enqueueWrite],
  );

  const layout = state?.binder.layout ?? '3x3';
  const { rows, cols, pocketWidth, pocketHeight } = pocketSize(
    layout,
    windowWidth,
    windowHeight,
    safeAreaBottom,
  );

  const removeExtra = useCallback(
    async (slotId: string) => {
      try {
        await removeTemplateExtra(db, binderId, slotId);
      } catch (e) {
        showFailure('remove failed', 'Could not remove this card', e, GENERIC_FAILURE);
        return;
      }
      await reload();
    },
    [binderId, reload],
  );

  // The pager's pan gesture takes over every hold, so a held-and-released extra opens its menu
  // from the drag's release instead of Pressable.onLongPress (see useBinderDrag onHoldRelease).
  const onPocketHold = useCallback(
    (pocket: TemplatePocketVM) => {
      // Only hand-added cards have a menu; the other pockets belong to the scope.
      if (!state?.removableSlotIds.has(pocket.slot.id)) return;
      setSheet({
        title: pocket.cardName ?? 'Card',
        options: [
          {
            label: 'Remove from this binder',
            destructive: true,
            onPress: () => void removeExtra(pocket.slot.id),
          },
        ],
      });
    },
    [state, removeExtra],
  );

  const finishSwap = useCallback(
    (source: TemplatePocketVM, target: TemplatePocketVM) => {
      if (target.slot.id === source.slot.id) return;
      try {
        swapTemplatePockets(db, binderId, source.slot.id, target.slot.id);
      } catch (e) {
        console.warn('[template] drag failed', errorSummary(e));
        Alert.alert('Card not moved', 'Something went wrong. Your pockets were not changed.');
        return;
      }
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      // Pocket contents come from the state read, so a drop shows after it reloads.
      void reload();
    },
    [binderId, reload],
  );

  // Only card pockets can be picked up, and only on flexible templates.
  const canDragPocket = useCallback(
    (pocket: TemplatePocketVM) => flexible && pocket.key.kind === 'card',
    [flexible],
  );

  const { panGesture, dragging, dragX, dragY, dragActive, measureGeometry } = useBinderDrag<TemplatePocketVM>({
    pagesRef,
    currentPageRef,
    pagerRef,
    flipPage,
    layoutGrid: { rows, cols, pocketWidth, pocketHeight },
    canDrag: canDragPocket,
    onDrop: finishSwap,
    onHoldRelease: onPocketHold,
  });

  // A re-sort moves whole slot rows, so the card-move animation needs the reloaded state: the
  // destination slot ids only exist in it. The Binder screen stays mounted under the preview, so
  // its state is stale until the focus reload below lands; hold the moves back until then.
  const [movesReady, setMovesReady] = useState(false);
  const appliedMovesParam = route.params.appliedMoves;
  const appliedMovesRef = useRef(appliedMovesParam);
  appliedMovesRef.current = appliedMovesParam;
  useEffect(() => {
    if (!appliedMovesParam) setMovesReady(false);
  }, [appliedMovesParam]);

  // Template pages hold pockets only for the visible spread, so ids come from the full list.
  const slotIdAt = useCallback((page: number, index: number) => {
    const current = stateRef.current;
    if (!current) return undefined;
    const { slotsPerPage } = layoutSpec(current.binder.layout);
    return current.pockets[page * slotsPerPage + index]?.slotId;
  }, []);
  const cardMovePlayback = useCardMovePlayback({
    appliedMoves: flexible && movesReady ? appliedMovesParam : undefined,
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

  return (
    <View style={styles.container}>
      <BinderPager
        pager={pager}
        pages={pages}
        {...(flexible
          ? {
              gesture: panGesture,
              scrollEnabled: dragging === null && cardMove === null,
              onPagerLayout: measureGeometry,
            }
          : {})}
        // Only the visible spread has view models, so render no further than that.
        renderWindow={TEMPLATE_RENDER_WINDOW}
        renderPage={(page) => (
          <PageGrid
            layout={state.binder.layout}
            pockets={page.pockets}
            pocketWidth={pocketWidth}
            gap={GRID_GAP}
            hiddenSlotIds={flexible ? hiddenSlotIds : undefined}
            onPocketPress={onPocketPress}
            removableSlotIds={state.removableSlotIds}
            onRemovePocket={(pocket) => void removeExtra(pocket.slot.id)}
          />
        )}
        pagerOverlay={
          flexible &&
          cardMoveShown &&
          cardMove && (
            <CardMoveOverlay
              moves={cardMove.moves}
              geometry={pagerGridGeometry(cols, rows, pocketWidth, pocketHeight, windowWidth, pagerHeight)}
              imageFor={cardMovePlayback.imageFor}
              owned={owned}
              onDone={cardMovePlayback.finish}
              playing={cardMove.playing}
            />
          )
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
  headerIcon: { color: '#e3350d', fontSize: 18, fontWeight: '600' },
  headerText: { color: '#e3350d', fontSize: 15, fontWeight: '600' },
});
