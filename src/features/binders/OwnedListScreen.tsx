import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { db } from '../../db/client';
import { loadOwnedList } from '../../db/statsService';
import { ownedBySet, ownedSortItem } from '../../lib/binder/ownedList';
import type { OwnedRow } from '../../lib/binder/ownedList';
import { errorSummary } from '../../lib/errorSummary';
import { sortStatsItems } from '../../lib/template/statsSort';
import type { RootStackParamList } from '../../navigation/types';
import { variantLabel } from '../cards/variantLabels';

type Props = NativeStackScreenProps<RootStackParamList, 'BinderStats'>;
type Order = 'by-set' | 'newest';

/** Collection binders have no checklist to complete; this lists what the pockets hold. */
export function OwnedListScreen({ route, navigation }: Props) {
  const { binderId } = route.params;
  const [rows, setRows] = useState<OwnedRow[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [order, setOrder] = useState<Order>('by-set');

  useLayoutEffect(() => {
    navigation.setOptions({ title: 'Cards' });
  }, [navigation]);

  useEffect(() => {
    let cancelled = false;
    void loadOwnedList(db, binderId)
      .then((loaded) => {
        if (!cancelled) setRows(loaded.rows);
      })
      .catch((e: unknown) => {
        console.warn('[owned] load failed', errorSummary(e));
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [binderId]);

  const sections = useMemo(() => (rows ? ownedBySet(rows) : []), [rows]);
  const newestFirst = useMemo(() => (rows ? sortStatsItems(rows, 'print-date', ownedSortItem) : []), [rows]);

  if (loadFailed) {
    return (
      <View style={styles.center}>
        <Text style={styles.hint}>Could not load cards.</Text>
      </View>
    );
  }

  if (!rows) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  if (rows.length === 0) {
    return (
      <View style={styles.center}>
        <Text style={styles.hint}>No cards in this binder yet.</Text>
      </View>
    );
  }

  const header = (
    <View style={styles.header}>
      <Text style={styles.count}>{rows.length} cards</Text>
      <View style={styles.toggle}>
        <ToggleOption label="By set" active={order === 'by-set'} onPress={() => setOrder('by-set')} />
        <ToggleOption label="Newest first" active={order === 'newest'} onPress={() => setOrder('newest')} />
      </View>
    </View>
  );

  if (order === 'by-set') {
    return (
      <SectionList
        style={styles.list}
        sections={sections}
        keyExtractor={(row) => row.slotId}
        stickySectionHeadersEnabled
        ListHeaderComponent={header}
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>{section.setName}</Text>
            <Text style={styles.sectionSub}>{section.data.length} cards</Text>
          </View>
        )}
        renderItem={({ item }) => <OwnedRowView row={item} />}
      />
    );
  }

  return (
    <FlatList
      style={styles.list}
      data={newestFirst}
      keyExtractor={(row) => row.slotId}
      ListHeaderComponent={header}
      renderItem={({ item }) => <OwnedRowView row={item} showSetName />}
    />
  );
}

function ToggleOption({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.toggleOption, active && styles.toggleOptionActive]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      <Text style={[styles.toggleText, active && styles.toggleTextActive]}>{label}</Text>
    </Pressable>
  );
}

function OwnedRowView({ row, showSetName = false }: { row: OwnedRow; showSetName?: boolean }) {
  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {row.number} {row.name}
        </Text>
        {showSetName && (
          <Text style={styles.rowSet} numberOfLines={1}>
            {row.setName}
          </Text>
        )}
      </View>
      <Text style={styles.rowVariant}>{variantLabel(row.variant)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { backgroundColor: '#fff' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  hint: { color: '#999', textAlign: 'center', lineHeight: 20 },
  header: { padding: 20, gap: 12, alignItems: 'center' },
  count: { fontSize: 28, fontWeight: '800' },
  toggle: { flexDirection: 'row', backgroundColor: '#eceff1', borderRadius: 8, padding: 2 },
  toggleOption: { paddingHorizontal: 16, paddingVertical: 6, borderRadius: 6 },
  toggleOptionActive: { backgroundColor: '#fff' },
  toggleText: { fontSize: 13, color: '#78909c', fontWeight: '600' },
  toggleTextActive: { color: '#e3350d' },
  sectionHeader: {
    backgroundColor: '#f5f5f5',
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  sectionTitle: { fontSize: 14, fontWeight: '700' },
  sectionSub: { fontSize: 12, color: '#888' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 7,
    gap: 8,
  },
  rowText: { flex: 1 },
  rowTitle: { fontSize: 13, color: '#333' },
  rowSet: { fontSize: 11, color: '#999' },
  rowVariant: { fontSize: 12, color: '#999' },
});
