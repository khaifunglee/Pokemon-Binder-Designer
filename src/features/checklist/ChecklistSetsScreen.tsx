import { useNavigation } from '@react-navigation/native';
import { desc, eq, sql } from 'drizzle-orm';
import { Image } from 'expo-image';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { browsableSet, searchCardsByQuery } from '../../db/cards';
import type { CardSearchHit } from '../../db/cards';
import { db } from '../../db/client';
import { setOwnedState } from '../../db/collectionService';
import { cards, collection, sets } from '../../db/schema';
import { useWatchedQuery } from '../../db/useWatchedQuery';
import { nextOwnedState, nextSparesState } from '../../lib/checklist/tapBursts';
import { reconcileOverrides } from '../../lib/checklist/overrides';
import type { OwnedState } from '../../lib/checklist/overrides';
import { errorSummary } from '../../lib/errorSummary';
import { parseSearchQuery, SEARCH_INPUT_MAX_LENGTH } from '../../lib/search';
import { SyncStatusLine } from '../catalogue/SyncStatusLine';
import { CARD_IMAGE_CACHE_POLICY } from '../cards/images';
import { OptionSheet } from './OptionSheet';
import { ChecklistRow } from './ChecklistRow';
import { useVariantMenu } from './useVariantMenu';

export function ChecklistSetsScreen() {
  const navigation = useNavigation();
  // useWatchedQuery, not useLiveQuery: a sync or an import writes these tables row by row.
  const setRows = useWatchedQuery(
    db.select().from(sets).where(browsableSet).orderBy(desc(sets.releaseDate)),
    [sets],
    [],
  );
  // Distinct owned cards per set (any variant counts as owned once).
  const ownedRows = useWatchedQuery(
    db
      .select({
        setId: cards.setId,
        owned: sql<number>`COUNT(DISTINCT ${cards.id})`.as('owned'),
      })
      .from(collection)
      .innerJoin(cards, eq(collection.cardId, cards.id))
      .groupBy(cards.setId),
    [collection, cards],
    [],
  );

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <Pressable
          onPress={() => navigation.navigate('Import')}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Import a CSV to your collection"
        >
          <Text style={styles.headerAction}>Import</Text>
        </Pressable>
      ),
    });
  }, [navigation]);

  const [query, setQuery] = useState('');
  const parsed = parseSearchQuery(query);
  const searching = parsed.words.length > 0 || parsed.number !== null;
  const [hits, setHits] = useState<CardSearchHit[]>([]);
  const { sheet, closeSheet, onVariantMenu } = useVariantMenu();

  useEffect(() => {
    if (!searching) {
      setHits([]);
      return;
    }
    let stale = false;
    const timer = setTimeout(() => {
      searchCardsByQuery(db, query, 50)
        .then((rows) => {
          if (!stale) setHits(rows);
        })
        .catch((e: unknown) => {
          console.warn('[checklist] search failed', errorSummary(e));
          if (!stale) setHits([]);
        });
    }, 150);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query, searching]);

  // Ownership for the result rows: the database state plus taps its echo has not confirmed yet.
  const allOwned = useWatchedQuery(db.select().from(collection), [collection], []);
  const dbOwned = useMemo(() => {
    const map = new Map<string, OwnedState>();
    for (const row of allOwned) map.set(`${row.cardId}::${row.variant}`, { spares: row.hasSpares });
    return map;
  }, [allOwned]);
  const [overrides, setOverrides] = useState<Map<string, OwnedState | null>>(new Map());
  useEffect(() => {
    setOverrides((prev) => reconcileOverrides(prev, dbOwned, new Map()));
  }, [dbOwned]);
  const overridesRef = useRef(overrides);
  overridesRef.current = overrides;
  const dbOwnedRef = useRef(dbOwned);
  dbOwnedRef.current = dbOwned;

  const tapRow = useCallback(
    (
      cardId: string,
      variant: string,
      nextState: (current: OwnedState | null) => OwnedState | null | undefined,
    ) => {
      const key = `${cardId}::${variant}`;
      const current =
        overridesRef.current.get(key) !== undefined
          ? (overridesRef.current.get(key) ?? null)
          : (dbOwnedRef.current.get(key) ?? null);
      const next = nextState(current);
      if (next === undefined) return;
      setOverrides((prev) => new Map(prev).set(key, next));
      setOwnedState(db, cardId, variant, next).catch((e: unknown) => {
        console.warn('[checklist] write failed', errorSummary(e));
        setOverrides((prev) => {
          const copy = new Map(prev);
          copy.delete(key);
          return copy;
        });
        Alert.alert("Couldn't save this change. Please try again.");
      });
    },
    [],
  );
  const onToggle = useCallback((cardId: string, variant: string) => tapRow(cardId, variant, nextOwnedState), [tapRow]);
  const onToggleSpares = useCallback((cardId: string, variant: string) => tapRow(cardId, variant, nextSparesState), [tapRow]);

  // One row per printed variant of each hit, as in a set checklist.
  const resultRows = useMemo(
    () =>
      hits.flatMap(({ card, setName }) =>
        (card.variants.length > 0 ? card.variants : ['normal']).map((variant) => ({ card, setName, variant })),
      ),
    [hits],
  );

  const ownedBySet = useMemo(
    () => new Map(ownedRows.map((r) => [r.setId, r.owned])),
    [ownedRows],
  );

  return (
    <View style={styles.screen}>
      <SyncStatusLine />
      <TextInput
        style={styles.search}
        placeholder="Search name, set or number (e.g. Pikachu 025/165)"
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
        maxLength={SEARCH_INPUT_MAX_LENGTH}
        clearButtonMode="while-editing"
      />
      {searching ? (
        <FlatList
          style={styles.list}
          data={resultRows}
          keyExtractor={(r) => `${r.card.id}::${r.variant}`}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={styles.hint}>No matches in downloaded sets.</Text>}
          renderItem={({ item }) => {
            const key = `${item.card.id}::${item.variant}`;
            const override = overrides.get(key);
            const state = override !== undefined ? override : (dbOwned.get(key) ?? null);
            return (
              <ChecklistRow
                card={item.card}
                variant={item.variant}
                setName={item.setName}
                owned={state !== null}
                spares={state?.spares ?? false}
                onToggle={onToggle}
                onToggleSpares={onToggleSpares}
                onVariantMenu={onVariantMenu}
              />
            );
          }}
        />
      ) : (
      <FlatList
        style={styles.list}
        keyboardShouldPersistTaps="handled"
        data={setRows}
        keyExtractor={(s) => s.id}
        renderItem={({ item }) => {
          const owned = ownedBySet.get(item.id) ?? 0;
          return (
            <Pressable
              style={styles.row}
              onPress={() => navigation.navigate('Checklist', { setId: item.id })}
            >
              <Image
                source={{ uri: item.symbolUri ?? undefined }}
                style={styles.symbol}
                contentFit="contain"
                cachePolicy={CARD_IMAGE_CACHE_POLICY}
              />
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>{item.name}</Text>
                <Text style={styles.rowSub}>
                  {item.series} · {owned}/{item.total} owned
                </Text>
              </View>
              <View style={styles.progressTrack}>
                <View
                  style={[
                    styles.progressFill,
                    { width: `${Math.min(100, (owned / Math.max(1, item.total)) * 100)}%` },
                  ]}
                />
              </View>
            </Pressable>
          );
        }}
      />
      )}
      <OptionSheet sheet={sheet} onClose={closeSheet} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  list: { backgroundColor: '#fff' },
  search: {
    margin: 12,
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
  },
  hint: { textAlign: 'center', color: '#999', marginTop: 32, paddingHorizontal: 24 },
  headerAction: { fontSize: 15, color: '#e3350d', fontWeight: '600' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 12,
  },
  symbol: { width: 28, height: 28 },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 15, fontWeight: '500' },
  rowSub: { fontSize: 12, color: '#888' },
  progressTrack: {
    width: 56,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#eceff1',
    overflow: 'hidden',
  },
  progressFill: { height: 6, borderRadius: 3, backgroundColor: '#66bb6a' },
});
