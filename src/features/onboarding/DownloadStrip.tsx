import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { StripState } from '../../lib/onboarding/tourGate';

/** Download status under the tour. Only the "paused" strip is tappable: it closes the tour so Retry shows. */
export function DownloadStrip({
  state,
  progress,
  message,
  onFix,
}: {
  state: StripState;
  progress: number;
  message: string | null;
  onFix: () => void;
}) {
  if (state === 'paused') {
    return (
      <Pressable style={[styles.strip, styles.paused]} onPress={onFix} accessibilityRole="button">
        <Text style={styles.pausedText}>Download paused · Fix</Text>
      </Pressable>
    );
  }
  if (state === 'ready') {
    return (
      <View style={styles.strip}>
        <Text style={styles.readyText}>Catalogue ready ✓</Text>
      </View>
    );
  }
  return (
    <View style={styles.strip}>
      <View style={styles.track}>
        <View style={[styles.bar, { width: `${Math.round(progress * 100)}%` }]} />
      </View>
      <Text style={styles.message} numberOfLines={1}>
        {message ?? 'Downloading one-time card database…'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: {
    paddingHorizontal: 24,
    paddingVertical: 10,
    gap: 6,
    borderTopWidth: 1,
    borderTopColor: '#eceff1',
    backgroundColor: '#fafafa',
    alignItems: 'center',
  },
  track: {
    width: '100%',
    height: 4,
    borderRadius: 2,
    backgroundColor: '#eceff1',
    overflow: 'hidden',
  },
  bar: { height: 4, backgroundColor: '#e3350d' },
  message: { fontSize: 12, color: '#666' },
  readyText: { fontSize: 13, fontWeight: '600', color: '#2e7d32' },
  paused: { backgroundColor: '#fff3e0' },
  pausedText: { fontSize: 13, fontWeight: '600', color: '#e65100' },
});
