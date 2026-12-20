import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { desc } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { browsableSet, searchCardsByQuery } from '../../db/cards';
import type { CardSearchHit } from '../../db/cards';
import { db } from '../../db/client';
import { sets } from '../../db/schema';
import type { CardRow } from '../../db/schema';
import { errorSummary } from '../../lib/errorSummary';
import { parseSearchQuery, SEARCH_INPUT_MAX_LENGTH } from '../../lib/search';
import type { RootStackParamList } from '../../navigation/types';
import { OptionSheet } from '../checklist/OptionSheet';
import type { SheetSpec } from '../checklist/OptionSheet';
import { CARD_IMAGE_CACHE_POLICY } from './images';
import { addExtraUsesVariants, pickCard } from './pickTarget';
import { variantLabel } from './variantLabels';

type Props = NativeStackScreenProps<RootStackParamList, 'PickerSets'>;

export function PickerSetsScreen({ route, navigation }: Props) {
  const { binderId } = route.params;
  const params = route.params;
  // Complete-mode and artist extras take any variant, so only master-mode extras offer the menu.
  // Read once: it is a synchronous DB query and the screen re-renders on every keystroke.
  const [canChooseVariant] = useState(() => 'slotId' in params || addExtraUsesVariants(db, binderId));
  // A quick double tap would add the card, then alert "Already in this binder".
  const picking = useRef(false);
  const { data: setRows } = useLiveQuery(
    db.select().from(sets).where(browsableSet).orderBy(desc(sets.releaseDate)),
  );
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CardSearchHit[]>([]);
  const [sheet, setSheet] = useState<SheetSpec | null>(null);
  const parsed = parseSearchQuery(query);
  const searching = parsed.words.length > 0 || parsed.number !== null;

  useEffect(() => {
    if (!searching) {
      setResults([]);
      return;
    }
    let stale = false;
    const timer = setTimeout(() => {
      searchCardsByQuery(db, query, 50)
        .then((rows) => {
          if (!stale) setResults(rows);
        })
        .catch((e: unknown) => {
          console.warn('[picker] search failed', errorSummary(e));
          if (!stale) setResults([]);
        });
    }, 150);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query, searching]);

  const pick = async (card: CardRow, variant?: string) => {
    if (picking.current) return;
    picking.current = true;
    try {
      if (await pickCard(db, params, card, variant)) navigation.goBack();
    } finally {
      picking.current = false;
    }
  };

  const pickVariant = (card: CardRow) => {
    if (!canChooseVariant || card.variants.length < 2) return;
    // OptionSheet, not Alert: Android drops alert buttons past the third.
    setSheet({
      title: card.name,
      message: 'Choose a variant',
      options: card.variants.map((variant) => ({
        label: variantLabel(variant),
        onPress: () => void pick(card, variant),
      })),
    });
  };

  return (
    <View style={styles.container}>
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
          data={results}
          keyExtractor={(hit) => hit.card.id}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <Text style={styles.hint}>
              No matches in downloaded sets. Browse a set below to download it.
            </Text>
          }
          renderItem={({ item: { card: item, setName } }) => (
            <Pressable
              style={styles.row}
              onPress={() => void pick(item)}
              onLongPress={() => pickVariant(item)}
            >
              <Image
                source={{ uri: item.imageSmallUri ?? undefined }}
                style={styles.cardThumb}
                contentFit="contain"
                cachePolicy={CARD_IMAGE_CACHE_POLICY}
              />
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>{item.name}</Text>
                <Text style={styles.rowSub}>
                  {setName} · #{item.number}
                </Text>
              </View>
            </Pressable>
          )}
        />
      ) : (
        <FlatList
          data={setRows ?? []}
          keyExtractor={(s) => s.id}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => (
            <Pressable
              style={styles.row}
              onPress={() =>
                navigation.navigate(
                  'PickerCards',
                  'slotId' in params
                    ? { binderId, slotId: params.slotId, setId: item.id }
                    : { binderId, addExtra: true, setId: item.id },
                )
              }
            >
              <Image
                source={{ uri: item.symbolUri ?? undefined }}
                style={styles.setSymbol}
                contentFit="contain"
                cachePolicy={CARD_IMAGE_CACHE_POLICY}
              />
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>{item.name}</Text>
                <Text style={styles.rowSub}>
                  {item.series} · {item.total} cards
                  {item.cardsIngestedAt ? ' · downloaded' : ''}
                </Text>
              </View>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
          )}
        />
      )}
      <OptionSheet sheet={sheet} onClose={() => setSheet(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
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
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 12,
  },
  setSymbol: { width: 28, height: 28 },
  cardThumb: { width: 40, height: 56 },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 15, fontWeight: '500' },
  rowSub: { fontSize: 12, color: '#888' },
  chevron: { fontSize: 20, color: '#ccc' },
});
