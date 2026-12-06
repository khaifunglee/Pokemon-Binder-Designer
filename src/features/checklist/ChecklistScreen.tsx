import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { asc, eq, sql } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import * as Haptics from 'expo-haptics';
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { db } from '../../db/client';
import { setOwnedState } from '../../db/collectionService';
import { resyncSet } from '../../db/catalogueSync';
import { cards, collection, sets } from '../../db/schema';
import type { CardRow } from '../../db/schema';
import {
  addManualVariant,
  removeManualVariant,
  VariantInUseError,
} from '../../db/variantService';
import { reconcileOverrides } from '../../lib/checklist/overrides';
import { errorSummary } from '../../lib/errorSummary';
import { isUserFacingError } from '../../lib/userFacingError';
import { isIncompleteSet } from '../../lib/tcgdex/syncPlan';
import { addableVariants } from '../../lib/tcgdex/variants';
import { useSetBusy } from '../../state/syncStore';
import type { RootStackParamList } from '../../navigation/types';
import { SyncStatusLine } from '../catalogue/SyncStatusLine';
import { OptionSheet } from './OptionSheet';
import type { SheetSpec } from './OptionSheet';
import { CardFace } from '../cards/CardFace';
import { variantLabel } from '../cards/variantLabels';

/** Quiet time after a row's last tap before its state is written. */
const TAP_SETTLE_MS = 300;

type Props = NativeStackScreenProps<RootStackParamList, 'Checklist'>;

/** One checklist row per printed variant of each card. */
interface ChecklistEntry {
  card: CardRow;
  variant: string;
}

interface RowProps {
  card: CardRow;
  variant: string;
  owned: boolean;
  /** Has more than one copy; only meaningful when owned. */
  spares: boolean;
  onToggle: (cardId: string, variant: string) => void;
  onToggleSpares: (cardId: string, variant: string) => void;
  onVariantMenu: (card: CardRow) => void;
}

/** Memoized: a toggle re-renders only the row it changed. */
const ChecklistRow = memo(function ChecklistRow({
  card,
  variant,
  owned,
  spares,
  onToggle,
  onToggleSpares,
  onVariantMenu,
}: RowProps) {
  return (
    <Pressable
      style={[styles.row, owned && styles.rowOwned]}
      onPress={() => onToggle(card.id, variant)}
      onLongPress={() => onVariantMenu(card)}
    >
      <CardFace
        name={card.name}
        number={card.number}
        imageUri={card.imageSmallUri ?? card.imageLargeUri}
        style={styles.thumb}
        contentFit="contain"
      />
      <View style={styles.rowText}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          #{card.number} {card.name}
        </Text>
        <Text style={styles.rowSub}>
          {variantLabel(variant)}
          {card.rarity ? ` · ${card.rarity}` : ''}
          {card.manualVariants.includes(variant) ? ' · added by you' : ''}
        </Text>
      </View>
      {owned ? (
        <Pressable
          hitSlop={8}
          onPress={() => onToggleSpares(card.id, variant)}
          accessibilityLabel="Has spares"
          accessibilityState={{ selected: spares }}
          style={[styles.sparesChip, spares && styles.sparesChipOn]}
        >
          <Text style={[styles.sparesText, spares && styles.sparesTextOn]}>{'>1'}</Text>
        </Pressable>
      ) : (
        <View style={styles.checkbox} />
      )}
    </Pressable>
  );
});

/**
 * Rapid multi-tap checklist. Taps update optimistic overrides
 * synchronously (instant visual feedback) while the SQLite write and the
 * live query confirm in the background.
 */
export function ChecklistScreen({ route, navigation }: Props) {
  const { setId } = route.params;
  /** Being downloaded or topped up, by ↻ or the background sync. */
  const busy = useSetBusy(setId);
  /** key → optimistic state (null = not owned); cleared on DB echo. */
  const [overrides, setOverrides] = useState<Map<string, { spares: boolean } | null>>(new Map());

  const { data: setRows } = useLiveQuery(
    db.select().from(sets).where(eq(sets.id, setId)),
    [setId],
  );
  const { data: cardRows, updatedAt: cardsLoadedAt } = useLiveQuery(
    db
      .select()
      .from(cards)
      .where(eq(cards.setId, setId))
      .orderBy(asc(sql`CAST(${cards.number} AS INTEGER)`), asc(cards.number)),
    [setId],
  );
  const { data: ownedRows } = useLiveQuery(
    db
      .select({
        cardId: collection.cardId,
        variant: collection.variant,
        spares: collection.hasSpares,
      })
      .from(collection)
      .innerJoin(cards, eq(collection.cardId, cards.id))
      .where(eq(cards.setId, setId)),
    [setId],
  );

  // One row per (card, variant) — holos and reverses are tracked apart.
  const entries = useMemo<ChecklistEntry[]>(
    () =>
      (cardRows ?? []).flatMap((card) =>
        (card.variants.length > 0 ? card.variants : ['normal']).map((variant) => ({
          card,
          variant,
        })),
      ),
    [cardRows],
  );

  const dbOwnedByKey = useMemo(() => {
    const map = new Map<string, { spares: boolean }>();
    for (const row of ownedRows ?? []) {
      map.set(`${row.cardId}::${row.variant}`, { spares: row.spares });
    }
    return map;
  }, [ownedRows]);

  // The latest database state, for reconciling after a write settles.
  const dbOwnedRef = useRef(dbOwnedByKey);
  useLayoutEffect(() => {
    dbOwnedRef.current = dbOwnedByKey;
  }, [dbOwnedByKey]);

  // Rows with a write scheduled or in flight. An override is only dropped
  // once its row has none, so a late echo can't flash an old value.
  const pendingWrites = useRef(new Map<string, number>());

  // Writes run one at a time, so a burst on one row can't race another row's.
  const writeQueue = useRef<Promise<unknown>>(Promise.resolve());
  const runWrite = useCallback((key: string, write: () => Promise<unknown>) => {
    const pending = pendingWrites.current;
    writeQueue.current = writeQueue.current
      .then(write)
      .catch((e: unknown) => {
        console.warn('[checklist] write failed', errorSummary(e));
        // Write failed: drop the optimistic value so the row shows truth, unless
        // a later write for this row is pending (it will settle the row). The
        // count still includes this write until `finally` runs.
        if ((pending.get(key) ?? 0) > 1) return;
        setOverrides((prev) => {
          if (!prev.has(key)) return prev;
          const next = new Map(prev);
          next.delete(key);
          return next;
        });
      })
      .finally(() => {
        const left = (pending.get(key) ?? 1) - 1;
        if (left > 0) pending.set(key, left);
        else pending.delete(key);
        // The echo may already have arrived while this write was pending.
        setOverrides((prev) => reconcileOverrides(prev, dbOwnedRef.current, pending));
      });
  }, []);

  // An override clears only when the DB echo CONFIRMS it and no write for the
  // row is pending. Clearing on write completion alone is too early (the live
  // query re-read lags the write), which flashed rows back to their old value.
  useEffect(() => {
    setOverrides((prev) => reconcileOverrides(prev, dbOwnedByKey, pendingWrites.current));
  }, [dbOwnedByKey]);

  const stateFor = useCallback(
    (key: string): { spares: boolean } | null => {
      const override = overrides.get(key);
      if (override !== undefined) return override;
      return dbOwnedByKey.get(key) ?? null;
    },
    [overrides, dbOwnedByKey],
  );

  const ownedCount = useMemo(() => {
    let n = 0;
    for (const e of entries) {
      if (stateFor(`${e.card.id}::${e.variant}`) !== null) n++;
    }
    return n;
  }, [entries, stateFor]);

  // A ref, so the tap handlers stay stable (rows are memoized) while still
  // seeing the state on screen, which includes optimistic overrides.
  const stateForRef = useRef(stateFor);
  useLayoutEffect(() => {
    stateForRef.current = stateFor;
  }, [stateFor]);

  // Taps change only the screen; each row's final state is written once,
  // TAP_SETTLE_MS after its last tap. One write per burst means one echo, so
  // there's no stream of intermediate echoes to flash back. `tapped` holds
  // the latest tapped state synchronously, because two taps can land before
  // a re-render updates stateForRef.
  const tapped = useRef(
    new Map<string, { cardId: string; variant: string; state: { spares: boolean } | null }>(),
  );
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const flushRow = useCallback(
    (key: string) => {
      const timer = timers.current.get(key);
      if (timer !== undefined) clearTimeout(timer);
      timers.current.delete(key);
      const entry = tapped.current.get(key);
      if (!entry) return;
      tapped.current.delete(key);
      // The row's pending count was taken when the burst started.
      runWrite(key, () => setOwnedState(db, entry.cardId, entry.variant, entry.state));
    },
    [runWrite],
  );

  // Leaving the screen mid-burst still saves the last tap.
  useEffect(() => {
    const pendingTimers = timers.current;
    return () => {
      for (const key of [...pendingTimers.keys()]) flushRow(key);
    };
  }, [flushRow]);

  const tapRow = useCallback(
    (
      cardId: string,
      variant: string,
      nextState: (current: { spares: boolean } | null) => { spares: boolean } | null | undefined,
    ) => {
      const key = `${cardId}::${variant}`;
      const current = tapped.current.has(key)
        ? (tapped.current.get(key)?.state ?? null)
        : stateForRef.current(key);
      const next = nextState(current);
      if (next === undefined) return false;
      tapped.current.set(key, { cardId, variant, state: next });
      setOverrides((prev) => new Map(prev).set(key, next));
      const existing = timers.current.get(key);
      if (existing === undefined) {
        const pending = pendingWrites.current;
        pending.set(key, (pending.get(key) ?? 0) + 1);
      } else {
        clearTimeout(existing);
      }
      timers.current.set(
        key,
        setTimeout(() => flushRow(key), TAP_SETTLE_MS),
      );
      return true;
    },
    [flushRow],
  );

  const onToggle = useCallback(
    (cardId: string, variant: string) => {
      // Re-owning starts without spares, as un-owning clears them.
      tapRow(cardId, variant, (current) => (current ? null : { spares: false }));
      void Haptics.selectionAsync();
    },
    [tapRow],
  );

  const onToggleSpares = useCallback(
    (cardId: string, variant: string) => {
      // Not owned (e.g. un-owned by a rapid tap): nothing to flag.
      tapRow(cardId, variant, (current) => (current ? { spares: !current.spares } : undefined));
    },
    [tapRow],
  );

  // Long-press: add a variant TCGdex doesn't list, or remove one you added.
  // Three steps to add: long-press → Add variant → pick.
  const [sheet, setSheet] = useState<SheetSpec | null>(null);
  const onVariantMenu = useCallback((card: CardRow) => {
    const fail = (e: unknown) => {
      if (e instanceof VariantInUseError) {
        Alert.alert(
          "Can't remove variant",
          'You own or have placed this variant. Remove it from your collection and binders first.',
        );
        return;
      }
      // Other errors can carry SQL with bound values; show fixed text, log the class only.
      console.warn('[checklist] variant change failed', errorSummary(e));
      Alert.alert('Variant not changed', 'Something went wrong. Please try again.');
    };
    const addSheet: SheetSpec = {
      title: 'Add variant',
      message: "For variants TCGdex doesn't list.",
      options: addableVariants(card.variants).map((variant) => ({
        label: variantLabel(variant),
        onPress: () => void addManualVariant(db, card.id, variant).catch(fail),
      })),
    };
    setSheet({
      title: `#${card.number} ${card.name}`,
      options: [
        // Defer so the first sheet finishes closing before the next opens.
        { label: 'Add variant', onPress: () => setTimeout(() => setSheet(addSheet), 0) },
        ...card.manualVariants.map((variant) => ({
          label: `Remove ${variantLabel(variant)}`,
          destructive: true,
          onPress: () => void removeManualVariant(db, card.id, variant).catch(fail),
        })),
      ],
    });
  }, []);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: setRows?.[0]?.name ?? 'Checklist',
      headerRight: () => (
        <View style={styles.headerRow}>
          {entries.length > 0 && (
            <Text style={styles.headerCount}>
              {ownedCount}/{entries.length}
            </Text>
          )}
          <Pressable
            hitSlop={10}
            disabled={busy}
            accessibilityLabel={busy ? 'Syncing this set' : 'Re-sync this set'}
            // Re-download the set's cards (plus the variant top-up if needed).
            onPress={() => {
              void resyncSet(db, setId).catch((e: unknown) => {
                if (isUserFacingError(e)) {
                  Alert.alert('Re-sync failed', e.message);
                  return;
                }
                // Raw errors can carry URLs or SQL; show fixed text, log the class only.
                console.warn('[checklist] re-sync failed', errorSummary(e));
                Alert.alert('Re-sync failed', 'Check your connection and try again.');
              });
            }}
          >
            <Text style={[styles.headerRefresh, busy && styles.headerRefreshOff]}>
              ↻
            </Text>
          </Pressable>
        </View>
      ),
    });
  }, [navigation, setRows, ownedCount, entries.length, busy, setId]);

  // Wait for the first read, so an already-downloaded set doesn't flash
  // the "not downloaded" message.
  if (cardsLoadedAt === undefined) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }
  if (entries.length === 0) {
    return (
      <View style={styles.center}>
        {busy && <ActivityIndicator />}
        <Text style={styles.hint}>
          {busy
            ? 'Syncing this set in the background…'
            : "This set hasn't downloaded yet. It will retry next time the app starts."}
        </Text>
      </View>
    );
  }

  const listedTotal = setRows?.[0]?.total ?? 0;
  const cardCount = cardRows?.length ?? 0;

  return (
    <View style={styles.screen}>
      <SyncStatusLine />
      {busy && (
        <View style={styles.notice}>
          <ActivityIndicator size="small" />
          <Text style={styles.noticeText}>Syncing this set in the background…</Text>
        </View>
      )}
      {isIncompleteSet(cardCount, listedTotal) && (
        <View style={styles.notice}>
          <Text style={styles.noticeText}>
            TCGdex lists {cardCount} of {listedTotal} cards so far. The rest will appear when
            TCGdex adds them.
          </Text>
        </View>
      )}
      <FlatList
        style={styles.list}
        data={entries}
      keyExtractor={(e) => `${e.card.id}::${e.variant}`}
      renderItem={({ item }) => {
        const state = stateFor(`${item.card.id}::${item.variant}`);
        return (
          <ChecklistRow
            card={item.card}
            variant={item.variant}
            owned={state !== null}
            spares={state?.spares ?? false}
            onToggle={onToggle}
            onToggleSpares={onToggleSpares}
            onVariantMenu={onVariantMenu}
          />
        );
      }}
      />
      <OptionSheet sheet={sheet} onClose={() => setSheet(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 6,
    backgroundColor: '#fff8e1',
  },
  noticeText: { flex: 1, fontSize: 12, color: '#6d5d00' },
  list: { backgroundColor: '#fff' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  hint: { color: '#999', textAlign: 'center' },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  headerCount: { color: '#66bb6a', fontWeight: '700', fontSize: 15 },
  headerRefresh: { color: '#e3350d', fontSize: 19, fontWeight: '600' },
  headerRefreshOff: { color: '#cfd8dc' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 12,
  },
  rowOwned: { backgroundColor: '#f1f8e9' },
  thumb: { width: 36, height: 50 },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 14, fontWeight: '500' },
  rowSub: { fontSize: 12, color: '#999' },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#cfd8dc',
  },
  sparesChip: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#cfd8dc',
  },
  sparesChipOn: { backgroundColor: '#66bb6a', borderColor: '#66bb6a' },
  sparesText: { fontSize: 13, fontWeight: '700', color: '#90a4ae' },
  sparesTextOn: { color: '#fff' },
});
