import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { pendingForBinder, useColourStore } from '../../state/colourStore';

/**
 * Slim, non-blocking line shown while card colours are worked out in the background,
 * only on the binder the queue is working on.
 */
export function ColourStatusLine({ binderId }: { binderId: string }) {
  const pending = useColourStore((s) => pendingForBinder(s, binderId));
  if (pending <= 0) return null;
  const message = `Working out colours for ${pending} ${pending === 1 ? 'card' : 'cards'}…`;
  return (
    <View style={styles.line} accessibilityRole="progressbar" accessibilityLabel={message}>
      <ActivityIndicator size="small" />
      <Text style={styles.text} numberOfLines={1}>
        {message}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 6,
    backgroundColor: '#f5f7f8',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#dde3e6',
  },
  text: { flex: 1, fontSize: 12, color: '#607d8b' },
});
