import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { CardRow } from '../../db/schema';
import { CardFace } from '../cards/CardFace';

interface Props {
  card: CardRow;
  subtitle: string;
  owned: boolean;
  onPress: () => void;
  /** Present on the species screen only: tap marks (or clears) the chase card. */
  chase?: { starred: boolean; onPress: () => void };
}

export function TemplateCardRow({ card, subtitle, owned, onPress, chase }: Props) {
  return (
    <Pressable
      style={[styles.row, owned && styles.rowOwned]}
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: owned }}
    >
      <CardFace
        name={card.name}
        number={card.number}
        imageUri={card.imageSmallUri ?? card.imageLargeUri}
        style={styles.thumb}
        contentFit="contain"
      />
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={1}>
          #{card.number} {card.name}
        </Text>
        <Text style={styles.sub} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
      {chase ? (
        <Pressable
          hitSlop={8}
          onPress={chase.onPress}
          accessibilityLabel={chase.starred ? 'Clear chase card' : 'Make this the chase card'}
        >
          <Text style={[styles.star, chase.starred && styles.starOn]}>{chase.starred ? '★' : '☆'}</Text>
        </Pressable>
      ) : null}
      <View style={[styles.checkbox, owned && styles.checkboxOn]}>
        {owned ? <Text style={styles.tick}>✓</Text> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 8, gap: 12 },
  rowOwned: { backgroundColor: '#f1f8e9' },
  thumb: { width: 40 },
  text: { flex: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: '500' },
  sub: { fontSize: 12, color: '#888' },
  star: { fontSize: 24, color: '#b0bec5' },
  starOn: { color: '#f9a825' },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: '#b0bec5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: { backgroundColor: '#66bb6a', borderColor: '#66bb6a' },
  tick: { color: '#fff', fontWeight: '700', fontSize: 14 },
});
