import { StyleSheet, Text, View } from 'react-native';

import { PageGrid } from '../../binders/PageGrid';
import { collectionPage, pocketWidthFor } from './sampleData';

/** A grid with the footer controls the page copy talks about: ⇪ export and the page label. */
export function PageToolsVisual({ width }: { width: number }) {
  const pocketWidth = pocketWidthFor(width, 3, 4, 38);
  return (
    <View style={styles.column}>
      <PageGrid layout="3x3" pockets={collectionPage()} pocketWidth={pocketWidth} gap={4} />
      <View style={styles.footer}>
        <View style={styles.callout}>
          <Text style={styles.share}>⇪</Text>
          <Text style={styles.calloutText}>Export PNG</Text>
        </View>
        <Text style={styles.arrow}>‹</Text>
        <View style={styles.callout}>
          <Text style={styles.pageLabel}>Page 1 of 3</Text>
          <Text style={styles.calloutText}>Page tools</Text>
        </View>
        <Text style={styles.arrow}>›</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  column: { alignItems: 'center', gap: 8 },
  footer: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  callout: { alignItems: 'center', gap: 2 },
  share: { fontSize: 20, color: '#e3350d' },
  pageLabel: { fontSize: 14, fontWeight: '600', color: '#e3350d' },
  calloutText: { fontSize: 11, color: '#546e7a' },
  arrow: { fontSize: 20, color: '#90a4ae' },
});
