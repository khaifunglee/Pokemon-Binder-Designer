import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { CardRow } from '../../db/schema';
import { CardFace } from '../cards/CardFace';
import { variantLabel } from '../cards/variantLabels';

interface RowProps {
  card: CardRow;
  variant: string;
  /** Shown in the subtitle when rows from several sets are listed together. */
  setName?: string;
  owned: boolean;
  /** Has more than one copy; only meaningful when owned. */
  spares: boolean;
  onToggle: (cardId: string, variant: string) => void;
  onToggleSpares: (cardId: string, variant: string) => void;
  onVariantMenu: (card: CardRow) => void;
}

/** Memoized: a toggle re-renders only the row it changed. */
export const ChecklistRow = memo(function ChecklistRow({
  card,
  variant,
  setName,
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
          {setName ? `${setName} · ` : ''}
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

const styles = StyleSheet.create({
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
