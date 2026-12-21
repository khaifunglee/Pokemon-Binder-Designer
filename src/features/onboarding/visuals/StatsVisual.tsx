import { StyleSheet, Text, View } from 'react-native';

export function StatsVisual({ width }: { width: number }) {
  return (
    <View style={[styles.card, { width: Math.min(width, 300) }]}>
      <Text style={styles.header}>Owned 45 / 120</Text>
      <View style={styles.track}>
        <View style={styles.bar} />
      </View>
      <View style={styles.row}>
        <Text style={styles.name}>Pikachu · 58/102</Text>
        <Text style={styles.price}>$4.20</Text>
      </View>
      <View style={styles.row}>
        <Text style={styles.name}>Charizard · 4/102</Text>
        <Text style={styles.price}>$310.00</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderColor: '#cfd8dc',
    borderRadius: 10,
    padding: 12,
    gap: 8,
    backgroundColor: '#fafafa',
  },
  header: { fontSize: 15, fontWeight: '700', color: '#111' },
  track: { height: 8, borderRadius: 4, backgroundColor: '#eceff1', overflow: 'hidden' },
  bar: { width: '37%', height: 8, backgroundColor: '#e3350d' },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  name: { fontSize: 13, color: '#333' },
  price: { fontSize: 13, fontWeight: '600', color: '#2e7d32' },
});
