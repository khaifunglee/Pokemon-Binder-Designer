import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';

import { db } from '../../db/client';
import type { CardRow } from '../../db/schema';
import { getTemplateState, loadScopeCatalogue, setChaseCard } from '../../db/templateService';
import { loadCardsWithSets } from '../../db/templateSetupService';
import { errorSummary } from '../../lib/errorSummary';
import type { RootStackParamList } from '../../navigation/types';
import { OptionSheet } from '../checklist/OptionSheet';
import { TemplateCardRow } from './TemplateCardRow';
import { showFailure } from './showFailure';
import { useOwnedToggle } from './useOwnedToggle';

type Props = NativeStackScreenProps<RootStackParamList, 'SpeciesCards'>;

export function SpeciesCardsScreen({ route, navigation }: Props) {
  const { binderId, slotId } = route.params;
  const [speciesCards, setSpeciesCards] = useState<
    { card: CardRow; setName: string }[] | null
  >(null);
  const [chaseCardId, setChaseCardId] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const { ownedCardIds, onCardPress, sheet, closeSheet } = useOwnedToggle();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const state = await getTemplateState(db, binderId);
      const pocket = state.pockets.find((p) => p.slotId === slotId);
      if (!pocket || pocket.key.kind !== 'dex') throw new Error('not a Pokédex pocket');
      const { species } = await loadScopeCatalogue(db, state.scope);
      // cardIdsByDex is already earliest print first.
      const cardIds = species.cardIdsByDex.get(pocket.key.dex) ?? [];
      const loaded = await loadCardsWithSets(db, cardIds);
      if (cancelled) return;
      navigation.setOptions({
        title: `#${String(pocket.key.dex).padStart(3, '0')} ${state.speciesNameByDex.get(pocket.key.dex) ?? ''}`.trim(),
      });
      setChaseCardId(pocket.chaseCardId);
      setSpeciesCards(
        cardIds.flatMap((id) => {
          const card = loaded.cards.get(id);
          return card ? [{ card, setName: loaded.sets.get(card.setId)?.name ?? card.setId }] : [];
        }),
      );
    })().catch((e: unknown) => {
      console.warn('[template] species load failed', errorSummary(e));
      if (!cancelled) setLoadFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [binderId, slotId, navigation]);

  const toggleChase = async (cardId: string) => {
    const next = chaseCardId === cardId ? null : cardId;
    try {
      await setChaseCard(db, slotId, next);
      setChaseCardId(next);
    } catch (e) {
      showFailure('chase write failed', 'Could not save the chase card', e, 'Something went wrong. Please try again.');
    }
  };

  if (loadFailed) {
    return (
      <View style={styles.center}>
        <Text>Could not load these cards. Go back and try again.</Text>
      </View>
    );
  }
  if (!speciesCards) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <FlatList
        data={speciesCards}
        keyExtractor={(entry) => entry.card.id}
        ListHeaderComponent={
          <Text style={styles.hint}>
            Star the card you want shown in this pocket. Without a star, the first card you owned
            stays in the pocket.
          </Text>
        }
        renderItem={({ item }) => (
          <TemplateCardRow
            card={item.card}
            subtitle={item.setName}
            owned={ownedCardIds.has(item.card.id)}
            onPress={() => onCardPress(item.card, null)}
            chase={{
              starred: chaseCardId === item.card.id,
              onPress: () => void toggleChase(item.card.id),
            }}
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
  hint: { fontSize: 13, color: '#78909c', padding: 16 },
});
