import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

import { listSetCards } from '../../db/cards';
import { db } from '../../db/client';
import type { CardRow } from '../../db/schema';
import { errorSummary } from '../../lib/errorSummary';
import { createPickGuard } from '../../lib/pickGuard';
import { filterByTextAndNumber, SEARCH_INPUT_MAX_LENGTH } from '../../lib/search';
import type { RootStackParamList } from '../../navigation/types';
import { OptionSheet } from '../checklist/OptionSheet';
import type { SheetSpec } from '../checklist/OptionSheet';
import { CardFace } from './CardFace';
import { addExtraUsesVariants, pickCard } from './pickTarget';
import { variantLabel } from './variantLabels';

type Props = NativeStackScreenProps<RootStackParamList, 'PickerCards'>;

const COLUMNS = 3;

export function PickerCardsScreen({ route, navigation }: Props) {
  const { binderId, setId } = route.params;
  const params = route.params;
  // Complete-mode and artist extras take any variant, so only master-mode extras offer the menu.
  // Read once: it is a synchronous DB query and the screen re-renders on every keystroke.
  const [canChooseVariant] = useState(() => 'slotId' in params || addExtraUsesVariants(db, binderId));
  // A quick double tap would add the card, then alert "Already in this binder".
  const [guardPick] = useState(createPickGuard);
  const pick = (card: CardRow, variant?: string) =>
    // Back past the set picker to the binder; stay put when the add was refused.
    guardPick(async () => {
      const added = await pickCard(db, params, card, variant);
      if (added) navigation.pop(2);
      return added;
    });
  const { width } = useWindowDimensions();
  const [cards, setCards] = useState<CardRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  /** Bumped by Retry to run the load again. */
  const [attempt, setAttempt] = useState(0);
  const [sheet, setSheet] = useState<SheetSpec | null>(null);
  const [query, setQuery] = useState('');
  const shownCards = useMemo(
    () => filterByTextAndNumber(cards, query, (card) => card),
    [cards, query],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const rows = await listSetCards(db, setId);
        if (cancelled) return;
        setCards(rows);
        if (rows.length === 0) {
          setError("This set hasn't downloaded yet. It will retry next time the app starts.");
        }
      } catch (e) {
        console.warn('[picker] card load failed', errorSummary(e));
        if (!cancelled) setLoadFailed(true);
      }
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [setId, attempt]);

  const cardWidth = Math.floor((width - 12 * 2 - 8 * (COLUMNS - 1)) / COLUMNS);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
        <Text style={styles.hint}>Downloading set…</Text>
      </View>
    );
  }
  if (loadFailed) {
    return (
      <View style={styles.center}>
        <Text style={styles.hint}>Could not load these cards.</Text>
        <Pressable
          hitSlop={12}
          accessibilityRole="button"
          onPress={() => {
            setLoadFailed(false);
            setLoading(true);
            setAttempt((n) => n + 1);
          }}
        >
          <Text style={styles.retry}>Retry</Text>
        </Pressable>
      </View>
    );
  }
  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.hint}>{error}</Text>
      </View>
    );
  }

  return (
    <>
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
        data={shownCards}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={<Text style={styles.hint}>No cards match.</Text>}
        keyExtractor={(c) => c.id}
        numColumns={COLUMNS}
        contentContainerStyle={styles.grid}
        columnWrapperStyle={styles.gridRow}
        renderItem={({ item }) => (
          <Pressable
            style={{ width: cardWidth }}
            onPress={() => void pick(item)}
            onLongPress={() => {
              // Variant choice; a plain tap places the default variant.
              if (!canChooseVariant || item.variants.length < 2) return;
              // OptionSheet, not Alert: Android drops alert buttons past the third.
              setSheet({
                title: item.name,
                message: 'Choose a variant',
                options: item.variants.map((variant) => ({
                  label: variantLabel(variant),
                  onPress: () => void pick(item, variant),
                })),
              });
            }}
          >
            <CardFace
              name={item.name}
              number={item.number}
              imageUri={item.imageSmallUri ?? item.imageLargeUri}
              style={[styles.card, { width: cardWidth, height: cardWidth / (63 / 88) }]}
              contentFit="contain"
              transition={100}
            />
            <Text style={styles.caption} numberOfLines={1}>
              #{item.number} {item.name}
            </Text>
          </Pressable>
        )}
      />
      <OptionSheet sheet={sheet} onClose={() => setSheet(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  hint: { color: '#999', textAlign: 'center' },
  retry: { color: '#e3350d', fontWeight: '600', fontSize: 15 },
  search: {
    margin: 12,
    marginBottom: 0,
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
  },
  grid: { padding: 12, gap: 8 },
  gridRow: { gap: 8 },
  card: { borderRadius: 6, backgroundColor: '#f0f0f0' },
  caption: { fontSize: 11, color: '#666', marginTop: 2, textAlign: 'center' },
});
