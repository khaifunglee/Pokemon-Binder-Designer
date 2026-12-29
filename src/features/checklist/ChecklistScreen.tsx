import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { asc, eq, sql } from 'drizzle-orm';
import * as Haptics from 'expo-haptics';
import {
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
  TextInput,
  View,
} from 'react-native';

import { db } from '../../db/client';
import { setOwnedState } from '../../db/collectionService';
import { resyncSet } from '../../db/catalogueSync';
import { cards, collection, sets } from '../../db/schema';
import type { CardRow } from '../../db/schema';
import { useWatchedQuery, useWatchedQueryState } from '../../db/useWatchedQuery';
import { filterByTextAndNumber, SEARCH_INPUT_MAX_LENGTH } from '../../lib/search';
import { reconcileOverrides } from '../../lib/checklist/overrides';
import { TapBursts, nextOwnedState, nextSparesState } from '../../lib/checklist/tapBursts';
import { errorSummary } from '../../lib/errorSummary';
import { isUserFacingError } from '../../lib/userFacingError';
import { isIncompleteSet } from '../../lib/tcgdex/syncPlan';
import { useSetBusy } from '../../state/syncStore';
import type { RootStackParamList } from '../../navigation/types';
import { SyncStatusLine } from '../catalogue/SyncStatusLine';
import { OptionSheet } from './OptionSheet';
import { ChecklistRow } from './ChecklistRow';
import { useVariantMenu } from './useVariantMenu';

/** Quiet time after a row's last tap before its state is written. */
const TAP_SETTLE_MS = 300;

type Props = NativeStackScreenProps<RootStackParamList, 'Checklist'>;

/** One checklist row per printed variant of each card. */
interface ChecklistEntry {
  card: CardRow;
  variant: string;
}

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

  // useWatchedQuery, not useLiveQuery: a sync or an import writes these tables row by row.
  const setRows = useWatchedQuery(
    db.select().from(sets).where(eq(sets.id, setId)),
    [sets],
    [setId],
  );
  const { data: cardRows, loaded: cardsLoaded } = useWatchedQueryState(
    db
      .select()
      .from(cards)
      .where(eq(cards.setId, setId))
      .orderBy(asc(sql`CAST(${cards.number} AS INTEGER)`), asc(cards.number)),
    [cards],
    [setId],
  );
  const ownedRows = useWatchedQuery(
    db
      .select({
        cardId: collection.cardId,
        variant: collection.variant,
        spares: collection.hasSpares,
      })
      .from(collection)
      .innerJoin(cards, eq(collection.cardId, cards.id))
      .where(eq(cards.setId, setId)),
    [collection, cards],
    [setId],
  );

  // One row per (card, variant) — holos and reverses are tracked apart.
  const entries = useMemo<ChecklistEntry[]>(
    () =>
      cardRows.flatMap((card) =>
        (card.variants.length > 0 ? card.variants : ['normal']).map((variant) => ({
          card,
          variant,
        })),
      ),
    [cardRows],
  );

  // Filters what is shown only; the header count and the toggles still cover the whole set.
  const [query, setQuery] = useState('');
  const shownEntries = useMemo(
    () => filterByTextAndNumber(entries, query, (e) => ({ name: e.card.name, number: e.card.number })),
    [entries, query],
  );

  const dbOwnedByKey = useMemo(() => {
    const map = new Map<string, { spares: boolean }>();
    for (const row of ownedRows) {
      map.set(`${row.cardId}::${row.variant}`, { spares: row.spares });
    }
    return map;
  }, [ownedRows]);

  // The latest database state, for reconciling after a write settles.
  const dbOwnedRef = useRef(dbOwnedByKey);
  useLayoutEffect(() => {
    dbOwnedRef.current = dbOwnedByKey;
  }, [dbOwnedByKey]);

  // Taps change only the screen; each row's final state is written once,
  // TAP_SETTLE_MS after its last tap (see TapBursts). An override is dropped
  // only once its row has no burst waiting or being written.
  const [bursts] = useState(
    () =>
      new TapBursts<{ spares: boolean } | null>({
        settleMs: TAP_SETTLE_MS,
        onWriteFailed: (key, e) => {
          console.warn('[checklist] write failed', errorSummary(e));
          // Show the database value again.
          setOverrides((prev) => {
            if (!prev.has(key)) return prev;
            const next = new Map(prev);
            next.delete(key);
            return next;
          });
        },
        // The echo may already have arrived while the write was pending.
        onWriteSettled: () =>
          setOverrides((prev) => reconcileOverrides(prev, dbOwnedRef.current, bursts.pending)),
      }),
  );

  // An override clears only when the DB echo CONFIRMS it and no write for the
  // row is pending. Clearing on write completion alone is too early (the live
  // query re-read lags the write), which flashed rows back to their old value.
  useEffect(() => {
    setOverrides((prev) => reconcileOverrides(prev, dbOwnedByKey, bursts.pending));
  }, [dbOwnedByKey, bursts]);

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

  // Leaving the screen mid-burst still saves the last tap.
  useEffect(() => () => bursts.flushAll(), [bursts]);

  const tapRow = useCallback(
    (
      cardId: string,
      variant: string,
      nextState: (current: { spares: boolean } | null) => { spares: boolean } | null | undefined,
    ) => {
      const key = `${cardId}::${variant}`;
      // A burst's latest state first: two taps can land before a re-render
      // updates stateForRef.
      const latest = bursts.latest(key);
      const next = nextState(latest !== undefined ? latest : stateForRef.current(key));
      if (next === undefined) return;
      setOverrides((prev) => new Map(prev).set(key, next));
      bursts.tap(key, next, (state) => setOwnedState(db, cardId, variant, state));
    },
    [bursts],
  );

  const onToggle = useCallback(
    (cardId: string, variant: string) => {
      tapRow(cardId, variant, nextOwnedState);
      void Haptics.selectionAsync();
    },
    [tapRow],
  );

  const onToggleSpares = useCallback(
    (cardId: string, variant: string) => tapRow(cardId, variant, nextSparesState),
    [tapRow],
  );

  const { sheet, closeSheet, onVariantMenu } = useVariantMenu();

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
            accessibilityRole="button"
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
  if (!cardsLoaded) {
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
  const cardCount = cardRows.length;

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
      <TextInput
        style={styles.search}
        placeholder="Search this set by name or number"
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
        maxLength={SEARCH_INPUT_MAX_LENGTH}
        clearButtonMode="while-editing"
      />
      <FlatList
        style={styles.list}
        keyboardShouldPersistTaps="handled"
        data={shownEntries}
        ListEmptyComponent={<Text style={styles.noMatches}>No cards match.</Text>}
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
      <OptionSheet sheet={sheet} onClose={closeSheet} />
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
  search: {
    marginHorizontal: 12,
    marginVertical: 8,
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 15,
  },
  noMatches: { textAlign: 'center', color: '#999', marginTop: 32 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  hint: { color: '#999', textAlign: 'center' },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  headerCount: { color: '#66bb6a', fontWeight: '700', fontSize: 15 },
  headerRefresh: { color: '#e3350d', fontSize: 19, fontWeight: '600' },
  headerRefreshOff: { color: '#cfd8dc' },
});
