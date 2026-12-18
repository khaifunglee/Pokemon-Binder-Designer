import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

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
import { createSerialQueue } from '../../lib/serialQueue';
import { pendingEntryText } from '../../lib/template/ownership';
import { pocketTapAction, toggleToastText } from '../../lib/template/pocketView';
import type { RootStackParamList } from '../../navigation/types';
import { BinderPager, useBinderPager } from '../binders/BinderPager';
import { PageGrid } from '../binders/PageGrid';
import { GRID_GAP, pocketSize } from '../binders/spreadLayout';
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
 * A template binder: pockets show what the collection owns. Tapping a pocket toggles owned;
 * there is no drag & drop, placing, moving, clearing, page adding or organizing here.
 */
export function TemplateBinderView({ route, navigation }: Props) {
  const { binderId, restoreOrder } = route.params;
  const pager = useBinderPager<TemplatePageVM>();
  const { state, pages, loadFailed, reload, cardInfo, owned } = useTemplateSpread(
    binderId,
    pager.currentPage,
  );
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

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
          <Pressable onPress={() => navigation.navigate('BinderStats', { binderId })} hitSlop={12}>
            <Text style={styles.headerText}>Stats</Text>
          </Pressable>
          <Pressable onPress={() => void requestRestoreOrder()} hitSlop={12}>
            <Text style={styles.headerText}>Restore order</Text>
          </Pressable>
        </View>
      ),
    });
  }, [navigation, state?.binder.name, requestRestoreOrder, binderId]);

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
      <BinderPager
        pager={pager}
        pages={pages}
        // Only the visible spread has view models, so render no further than that.
        renderWindow={TEMPLATE_RENDER_WINDOW}
        renderPage={(page) => (
          <PageGrid
            layout={state.binder.layout}
            pockets={page.pockets}
            pocketWidth={pocketWidth}
            gap={GRID_GAP}
            onPocketPress={onPocketPress}
          />
        )}
      />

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
  headerText: { color: '#e3350d', fontSize: 15, fontWeight: '600' },
});
