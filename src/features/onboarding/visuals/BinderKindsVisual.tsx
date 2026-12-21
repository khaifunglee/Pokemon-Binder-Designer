import { StyleSheet, Text, View } from 'react-native';

import { PageGrid } from '../../binders/PageGrid';
import { collectionPage, pocketWidthFor, templatePage } from './sampleData';

const GAP = 3;

export function BinderKindsVisual({ width }: { width: number }) {
  const pocketWidth = pocketWidthFor((width - 16) / 2, 3, GAP, 40);
  return (
    <View style={styles.row}>
      <View style={styles.column}>
        <PageGrid layout="3x3" pockets={templatePage()} pocketWidth={pocketWidth} gap={GAP} />
        <Text style={styles.label}>Template</Text>
      </View>
      <View style={styles.column}>
        <PageGrid layout="3x3" pockets={collectionPage()} pocketWidth={pocketWidth} gap={GAP} />
        <Text style={styles.label}>Collection</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 16, justifyContent: 'center' },
  column: { alignItems: 'center', gap: 6 },
  label: { fontSize: 12, fontWeight: '600', color: '#546e7a' },
});
