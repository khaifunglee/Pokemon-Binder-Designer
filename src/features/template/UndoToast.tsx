import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

export interface ToastSpec {
  /** A new id restarts the timer, so a newer toast replaces an older one. */
  id: number;
  text: string;
  onUndo: () => void;
}

const VISIBLE_MS = 4000;

/** A short message at the bottom of the screen with an Undo button, for the latest toggle only. */
export function UndoToast({ toast, onHide }: { toast: ToastSpec | null; onHide: () => void }) {
  const toastId = toast?.id ?? null;
  useEffect(() => {
    if (toastId === null) return;
    const timer = setTimeout(onHide, VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [toastId, onHide]);

  if (!toast) return null;
  return (
    <View style={styles.toast} accessibilityLiveRegion="polite">
      <Text style={styles.text} numberOfLines={2}>
        {toast.text}
      </Text>
      <Pressable
        accessibilityRole="button"
        hitSlop={8}
        onPress={() => {
          onHide();
          toast.onUndo();
        }}
      >
        <Text style={styles.undo}>Undo</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 24,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#263238',
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  text: { flex: 1, color: '#fff', fontSize: 14 },
  undo: { color: '#ffab91', fontSize: 14, fontWeight: '700' },
});
