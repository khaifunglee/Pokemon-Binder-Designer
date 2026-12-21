import { StyleSheet, Text, View } from 'react-native';

const MOVES = [
  'Page 1, pocket 3 → Page 2, pocket 1',
  'Page 2, pocket 5 → Page 1, pocket 3',
  'Page 3, pocket 2 → Page 3, pocket 7',
] as const;

export function MoveListVisual({ width }: { width: number }) {
  return (
    <View style={[styles.list, { width: Math.min(width, 320) }]}>
      {MOVES.map((move, i) => (
        <View key={move} style={styles.row}>
          <Text style={styles.step}>{i + 1}</Text>
          <Text style={styles.move}>{move}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: '#cfd8dc',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#fafafa',
  },
  step: { fontSize: 13, fontWeight: '700', color: '#e3350d', width: 14 },
  move: { fontSize: 13, color: '#333', flexShrink: 1 },
});
