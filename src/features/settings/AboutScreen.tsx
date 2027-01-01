import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errorSummary } from '../../lib/errorSummary';

// Published separately from the app (docs/store/site). Installed versions keep these addresses,
// so they must not change.
const SUPPORT_URL = 'https://khaifunglee.github.io/grail-pages/';
const PRIVACY_URL = 'https://khaifunglee.github.io/grail-pages/privacy.html';

const LINKS = [
  { label: 'Privacy policy', url: PRIVACY_URL },
  { label: 'Support', url: SUPPORT_URL },
] as const;

async function openLink(url: string): Promise<void> {
  try {
    await Linking.openURL(url);
  } catch (e) {
    console.warn('[about] could not open link', errorSummary(e));
    // The address is shown so it can still be typed in by hand.
    Alert.alert("Couldn't open the page", url);
  }
}

/** The unofficial notice, data credits, and the privacy policy link App Review requires in the app. */
export function AboutScreen() {
  const insets = useSafeAreaInsets();

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[styles.content, { paddingBottom: 12 + insets.bottom }]}
    >
      <View style={[styles.group, styles.text]}>
        <Text style={styles.heading} accessibilityRole="header">
          Unofficial app
        </Text>
        <Text style={styles.body}>
          Grail Pages is an unofficial, fan-made app. It is not affiliated with, endorsed by or sponsored by
          Nintendo, Creatures Inc., GAME FREAK inc., The Pokémon Company or TCGplayer. Pokémon names and card
          images belong to their owners.
        </Text>
      </View>
      <View style={[styles.group, styles.text]}>
        <Text style={styles.heading} accessibilityRole="header">
          Where the data comes from
        </Text>
        <Text style={styles.body}>
          Card data, images and TCGplayer prices: TCGdex. Exchange rates: frankfurter.dev.
        </Text>
      </View>
      <View style={styles.group}>
        {LINKS.map(({ label, url }) => (
          <Pressable key={label} style={styles.row} onPress={() => void openLink(url)} accessibilityRole="link">
            <Text style={styles.rowTitle}>{label}</Text>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f6f6f6' },
  content: { padding: 12, gap: 16 },
  group: { backgroundColor: '#fff', borderRadius: 10, overflow: 'hidden' },
  text: { padding: 16, gap: 6 },
  heading: { fontSize: 15, fontWeight: '600' },
  body: { fontSize: 15, lineHeight: 21, color: '#333' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    gap: 12,
  },
  rowTitle: { flex: 1, fontSize: 15, fontWeight: '600' },
  chevron: { fontSize: 22, color: '#888' },
});
