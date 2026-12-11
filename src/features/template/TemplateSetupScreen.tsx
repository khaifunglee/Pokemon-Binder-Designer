import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { db } from '../../db/client';
import type { CardRow } from '../../db/schema';
import { acknowledgePending, getTemplateState, loadScopeCatalogue } from '../../db/templateService';
import type { TemplateState } from '../../db/templateService';
import { loadCardsWithSets } from '../../db/templateSetupService';
import { errorSummary } from '../../lib/errorSummary';
import type { SpeciesIndex } from '../../lib/template/species';
import type { RootStackParamList } from '../../navigation/types';
import { variantLabel } from '../cards/variantLabels';
import { OptionSheet } from '../checklist/OptionSheet';
import { TemplateCardRow } from './TemplateCardRow';
import { useOwnedToggle } from './useOwnedToggle';

type Props = NativeStackScreenProps<RootStackParamList, 'TemplateSetup'>;

interface PocketEntry {
  slotId: string;
  card: CardRow;
  /** Set only for master-set pockets, which are one per variant. */
  variant: string | null;
}

interface SetupData {
  state: TemplateState;
  species: SpeciesIndex;
  sections: { title: string; data: PocketEntry[] }[];
}

async function loadSetupData(binderId: string): Promise<SetupData> {
  const state = await getTemplateState(db, binderId);
  const { species } = await loadScopeCatalogue(db, state.scope);
  if (state.scope.type === 'pokedex') return { state, species, sections: [] };

  const cardIds = state.pockets.flatMap((pocket) =>
    pocket.key.kind === 'card' ? [pocket.key.cardId] : [],
  );
  const { cards, sets } = await loadCardsWithSets(db, cardIds);
  const entriesBySet = new Map<string, PocketEntry[]>();
  for (const pocket of state.pockets) {
    if (pocket.key.kind !== 'card') continue;
    const card = cards.get(pocket.key.cardId);
    if (!card) continue;
    const entries = entriesBySet.get(card.setId) ?? [];
    entries.push({ slotId: pocket.slotId, card, variant: pocket.key.variant });
    entriesBySet.set(card.setId, entries);
  }
  const sections = [...entriesBySet.entries()]
    .map(([setId, data]) => ({
      title: sets.get(setId)?.name ?? setId,
      releaseDate: sets.get(setId)?.releaseDate ?? '',
      data,
    }))
    // Unknown release dates ('') go last, matching the species ordering.
    .sort((a, b) =>
      a.releaseDate === b.releaseDate
        ? a.title.localeCompare(b.title)
        : a.releaseDate === ''
          ? 1
          : b.releaseDate === ''
            ? -1
            : a.releaseDate < b.releaseDate
              ? -1
              : 1,
    )
    .map(({ title, data }) => ({ title, data }));
  return { state, species, sections };
}

export function TemplateSetupScreen({ route, navigation }: Props) {
  const { binderId } = route.params;
  const [data, setData] = useState<SetupData | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const { ownedKeys, ownedCardIds, onCardPress, sheet, closeSheet } = useOwnedToggle();
  const acknowledged = useRef(false);

  // Reload on focus so the chase star set on the species screen shows when coming back.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      loadSetupData(binderId)
        .then((loaded) => {
          if (!cancelled) setData(loaded);
        })
        .catch((e: unknown) => {
          console.warn('[template] setup load failed', errorSummary(e));
          if (!cancelled) setLoadFailed(true);
        });
      return () => {
        cancelled = true;
      };
    }, [binderId]),
  );

  const goToBinder = useCallback(
    () => navigation.replace('Binder', { binderId }),
    [navigation, binderId],
  );

  useLayoutEffect(() => {
    navigation.setOptions({
      title: 'Cards you already own',
      headerLeft: () => (
        <Pressable onPress={goToBinder} hitSlop={12}>
          <Text style={styles.headerAction}>Skip</Text>
        </Pressable>
      ),
      headerRight: () => (
        <Pressable onPress={goToBinder} hitSlop={12}>
          <Text style={styles.headerAction}>Done</Text>
        </Pressable>
      ),
    });
  }, [navigation, goToBinder]);

  // Ticks made here must not appear as a "put these in" list: the user just did them.
  // Every way out passes through here, including the back gesture.
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (event) => {
        if (acknowledged.current) return;
        event.preventDefault();
        acknowledgePending(db, binderId)
          .catch((e: unknown) => console.warn('[template] acknowledge failed', errorSummary(e)))
          .finally(() => {
            acknowledged.current = true;
            navigation.dispatch(event.data.action);
          });
      }),
    [navigation, binderId],
  );

  if (loadFailed) {
    return (
      <View style={styles.center}>
        <Text>Could not load this binder. Go back and try again.</Text>
      </View>
    );
  }
  if (!data) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  const { state, species, sections } = data;

  if (state.scope.type === 'pokedex') {
    const dexPockets = state.pockets.flatMap((pocket) =>
      pocket.key.kind === 'dex' ? [{ pocket, dex: pocket.key.dex }] : [],
    );
    return (
      <View style={styles.screen}>
        <FlatList
          data={dexPockets}
          keyExtractor={(item) => item.pocket.slotId}
          ListHeaderComponent={
            <Text style={styles.hint}>
              Open a Pokémon to tick the cards you own and star the one you want shown.
            </Text>
          }
          renderItem={({ item }) => {
            const anyOwned = (species.cardIdsByDex.get(item.dex) ?? []).some((id) =>
              ownedCardIds.has(id),
            );
            return (
              <Pressable
                style={styles.speciesRow}
                onPress={() =>
                  navigation.navigate('SpeciesCards', { binderId, slotId: item.pocket.slotId })
                }
              >
                <Text style={styles.speciesName}>
                  #{String(item.dex).padStart(3, '0')} {species.nameByDex.get(item.dex) ?? 'Unknown'}
                </Text>
                {item.pocket.chaseCardId ? <Text style={styles.star}>★</Text> : null}
                <Text style={[styles.ownedMark, anyOwned && styles.ownedMarkOn]}>
                  {anyOwned ? '✓' : ''}
                </Text>
                <Text style={styles.chevron}>›</Text>
              </Pressable>
            );
          }}
        />
        <OptionSheet sheet={sheet} onClose={closeSheet} />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <SectionList
        sections={sections}
        keyExtractor={(entry) => entry.slotId}
        stickySectionHeadersEnabled
        renderSectionHeader={({ section }) => <Text style={styles.sectionHeader}>{section.title}</Text>}
        renderItem={({ item }) => (
          <TemplateCardRow
            card={item.card}
            subtitle={item.variant ? variantLabel(item.variant) : (item.card.rarity ?? '')}
            owned={
              item.variant
                ? ownedKeys.has(`${item.card.id}::${item.variant}`)
                : ownedCardIds.has(item.card.id)
            }
            onPress={() => onCardPress(item.card, item.variant)}
          />
        )}
      />
      <OptionSheet sheet={sheet} onClose={closeSheet} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  headerAction: { fontSize: 15, color: '#e3350d', fontWeight: '600' },
  hint: { fontSize: 13, color: '#78909c', padding: 16 },
  sectionHeader: {
    fontSize: 13,
    fontWeight: '700',
    color: '#455a64',
    backgroundColor: '#eceff1',
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  speciesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#dde3e6',
  },
  speciesName: { flex: 1, fontSize: 16 },
  star: { fontSize: 18, color: '#f9a825' },
  ownedMark: { width: 20, fontSize: 16, color: '#66bb6a', textAlign: 'center' },
  ownedMarkOn: { fontWeight: '700' },
  chevron: { fontSize: 22, color: '#bbb' },
});
