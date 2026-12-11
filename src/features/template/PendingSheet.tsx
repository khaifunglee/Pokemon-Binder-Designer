import { FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';

/**
 * The put-in / take-out / swap list. Only Done acknowledges it; closing it any other way
 * (Android back) just hides it, so the list comes back on the next open.
 */
export function PendingSheet({
  lines,
  onDone,
  onClose,
}: {
  lines: string[] | null;
  onDone: () => void;
  onClose: () => void;
}) {
  return (
    <Modal visible={lines !== null} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.title}>Update your binder</Text>
          <Text style={styles.message}>Your collection changed since you last opened it.</Text>
          <FlatList
            style={styles.list}
            data={lines ?? []}
            keyExtractor={(_, index) => String(index)}
            initialNumToRender={20}
            renderItem={({ item }) => <Text style={styles.line}>{item}</Text>}
          />
          <View style={styles.divider} />
          <Pressable style={styles.done} accessibilityRole="button" onPress={onDone}>
            <Text style={styles.doneText}>Done</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    paddingTop: 16,
    paddingBottom: 28,
    maxHeight: '70%',
  },
  title: { fontSize: 16, fontWeight: '700', textAlign: 'center', paddingHorizontal: 16 },
  message: {
    fontSize: 13,
    color: '#78909c',
    textAlign: 'center',
    marginTop: 4,
    paddingHorizontal: 16,
  },
  list: { marginTop: 8 },
  line: { fontSize: 15, color: '#37474f', paddingVertical: 8, paddingHorizontal: 20 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: '#dde3e6' },
  done: { paddingVertical: 14, paddingHorizontal: 20 },
  doneText: { fontSize: 16, fontWeight: '600', color: '#1565c0', textAlign: 'center' },
});
