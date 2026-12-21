import { StyleSheet, Text, View } from 'react-native';

import { PageGrid } from '../../binders/PageGrid';
import { EMPTY_POCKET_SLOT_ID, pageWithEmptyPocket, pocketWidthFor } from './sampleData';

export function AddCardVisual({ width }: { width: number }) {
  const pocketWidth = pocketWidthFor(width, 3, 4, 44);
  return (
    <View style={styles.column}>
      <PageGrid
        layout="3x3"
        pockets={pageWithEmptyPocket()}
        pocketWidth={pocketWidth}
        gap={4}
        highlightSlotId={EMPTY_POCKET_SLOT_ID}
      />
      <Text style={styles.label}>Tap an empty pocket</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  column: { alignItems: 'center', gap: 6 },
  label: { fontSize: 12, fontWeight: '600', color: '#e3350d' },
});
