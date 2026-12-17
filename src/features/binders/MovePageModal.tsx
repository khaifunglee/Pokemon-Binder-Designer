import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

interface Props {
  visible: boolean;
  /** 1-based number of the page being moved. */
  pageNumber: number;
  pageCount: number;
  /** Receives the 1-based target position. */
  onMove: (toNumber: number) => void;
  onCancel: () => void;
}

export function MovePageModal({ visible, pageNumber, pageCount, onMove, onCancel }: Props) {
  const [text, setText] = useState('');

  useEffect(() => {
    if (visible) setText('');
  }, [visible, pageNumber]);

  // Number() accepts "1e1" and "0x2"; the digit check keeps this to plain whole numbers.
  const target = /^\d+$/.test(text.trim()) ? Number(text.trim()) : NaN;
  const canMove = Number.isInteger(target) && target >= 1 && target <= pageCount && target !== pageNumber;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.title}>Move page {pageNumber} to position:</Text>
          <View style={styles.inputRow}>
            <TextInput
              style={styles.input}
              value={text}
              onChangeText={setText}
              keyboardType="number-pad"
              maxLength={4}
              autoFocus
              accessibilityLabel="New page position"
            />
            <Text style={styles.ofText}>of {pageCount}</Text>
          </View>
          <View style={styles.actions}>
            <Pressable style={styles.actionBtn} onPress={onCancel}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
            <Pressable
              style={[styles.actionBtn, !canMove && styles.disabled]}
              disabled={!canMove}
              onPress={() => onMove(target)}
            >
              <Text style={styles.submitText}>Move</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 24 },
  sheet: { backgroundColor: '#fff', borderRadius: 12, padding: 20, gap: 12 },
  title: { fontSize: 18, fontWeight: '600' },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  input: {
    borderWidth: 1,
    borderColor: '#ccc',
    borderRadius: 8,
    padding: 10,
    fontSize: 16,
    minWidth: 80,
    textAlign: 'center',
  },
  ofText: { fontSize: 16, color: '#666' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 4 },
  actionBtn: { paddingHorizontal: 16, paddingVertical: 10 },
  disabled: { opacity: 0.4 },
  cancelText: { fontSize: 16, color: '#666' },
  submitText: { fontSize: 16, color: '#e3350d', fontWeight: '600' },
});
