import { StyleSheet } from 'react-native';

/** Shared by the three scope pickers. */
export const pickerStyles = StyleSheet.create({
  search: {
    margin: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#cfd8dc',
    borderRadius: 8,
    fontSize: 15,
  },
  row: { paddingHorizontal: 16, paddingVertical: 12, gap: 2 },
  rowSelected: { backgroundColor: '#ffebee' },
  rowDisabled: { opacity: 0.45 },
  rowTitle: { fontSize: 15, fontWeight: '500' },
  rowSub: { fontSize: 12, color: '#888' },
  segmentRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingBottom: 8 },
  segment: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#cfd8dc',
    alignItems: 'center',
  },
  segmentSelected: { backgroundColor: '#e3350d', borderColor: '#e3350d' },
  segmentText: { fontSize: 14, color: '#455a64', fontWeight: '600' },
  segmentTextSelected: { color: '#fff' },
});
