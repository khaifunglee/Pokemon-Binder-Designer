import { useNavigation } from '@react-navigation/native';
import { desc } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { useCallback, useLayoutEffect, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  createBinder,
  deleteBinder,
  duplicateBinder,
  updateBinder,
} from '../../db/binders';
import { db } from '../../db/client';
import { binders } from '../../db/schema';
import { getTemplateState } from '../../db/templateService';
import type { BinderRow } from '../../db/schema';
import { layoutSpec } from '../../lib/binder/layout';
import { errorSummary } from '../../lib/errorSummary';
import { OptionSheet } from '../checklist/OptionSheet';
import type { SheetSpec } from '../checklist/OptionSheet';
import { BinderFormModal } from './BinderFormModal';
import { STRATEGY_LABELS } from './strategyLabels';
import { SyncStatusLine } from '../catalogue/SyncStatusLine';
import { showFailure } from '../template/showFailure';

export function BinderListScreen() {
  const navigation = useNavigation();
  const { data } = useLiveQuery(
    db.select().from(binders).orderBy(desc(binders.updatedAt)),
  );
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<BinderRow | null>(null);
  const [sheet, setSheet] = useState<SheetSpec | null>(null);

  const chooseKind = useCallback(() => {
    Alert.alert('New binder', 'What kind of binder?', [
      { text: 'Template', onPress: () => navigation.navigate('CreateTemplate') },
      { text: 'Collection', onPress: () => setCreating(true) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, [navigation]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View style={styles.headerRow}>
          <Pressable
            onPress={() => navigation.navigate('Settings')}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Settings"
          >
            <Text style={styles.gearIcon}>⚙</Text>
          </Pressable>
          <Pressable onPress={() => navigation.navigate('ChecklistSets')} hitSlop={12}>
            <Text style={styles.headerAction}>Checklists</Text>
          </Pressable>
          <Pressable onPress={chooseKind} hitSlop={12}>
            <Text style={styles.addButton}>＋</Text>
          </Pressable>
        </View>
      ),
    });
  }, [navigation, chooseKind]);

  const confirmDelete = (binder: BinderRow) =>
    Alert.alert('Delete binder?', `"${binder.name}" and its pages will be removed.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => void deleteBinder(db, binder.id),
      },
    ]);

  // The put-in list must be dismissed before Restore order, and it lives on the binder screen.
  const restoreTemplateOrder = async (binder: BinderRow) => {
    try {
      const state = await getTemplateState(db, binder.id);
      if (state.pending.length > 0) {
        navigation.navigate('Binder', { binderId: binder.id, restoreOrder: true });
      } else {
        navigation.navigate('ResortMoves', { binderId: binder.id, template: true });
      }
    } catch (e) {
      showFailure('restore check failed', 'Could not restore order', e, 'Something went wrong. Please try again.');
    }
  };

  // OptionSheet, not Alert: Android drops alert buttons past the third. Options that open
  // another modal (rename form, strategy sheet) wait a tick for the sheet to close, as in ChecklistScreen.
  const showTemplateActions = (binder: BinderRow) => {
    setSheet({
      title: binder.name,
      options: [
        { label: 'Rename', onPress: () => setTimeout(() => setRenaming(binder), 0) },
        { label: 'Import to collection only…', onPress: () => navigation.navigate('Import') },
        { label: 'Restore order', onPress: () => void restoreTemplateOrder(binder) },
        { label: 'Delete', destructive: true, onPress: () => confirmDelete(binder) },
      ],
    });
  };

  const showResortStrategies = (binder: BinderRow) => {
    setSheet({
      title: 'Re-sort your physical binder by',
      options: STRATEGY_LABELS.map(([strategy, label]) => ({
        label,
        onPress: () => navigation.navigate('ResortMoves', { binderId: binder.id, strategy }),
      })),
    });
  };

  const showActions = (binder: BinderRow) => {
    if (binder.kind === 'template') {
      showTemplateActions(binder);
      return;
    }
    setSheet({
      title: binder.name,
      options: [
        { label: 'Rename', onPress: () => setTimeout(() => setRenaming(binder), 0) },
        {
          label: 'Import CSV…',
          onPress: () => navigation.navigate('Import', { binderId: binder.id }),
        },
        {
          label: 'Mirror capture…',
          onPress: () => navigation.navigate('MirrorCapture', { binderId: binder.id }),
        },
        {
          label: 'Physical re-sort…',
          onPress: () => setTimeout(() => showResortStrategies(binder), 0),
        },
        {
          label: 'Duplicate',
          onPress: async () => {
            try {
              await duplicateBinder(db, binder.id);
            } catch (e: unknown) {
              console.warn('duplicate failed', errorSummary(e));
              Alert.alert("Couldn't duplicate this binder. Please try again.");
            }
          },
        },
        { label: 'Delete', destructive: true, onPress: () => confirmDelete(binder) },
      ],
    });
  };

  return (
    <View style={styles.container}>
      <SyncStatusLine />
      <FlatList
        data={data ?? []}
        keyExtractor={(b) => b.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>No binders yet</Text>
            <Text style={styles.emptyBody}>Tap ＋ to create your first binder.</Text>
          </View>
        }
        renderItem={({ item }) => (
          <Pressable
            style={styles.row}
            onPress={() => navigation.navigate('Binder', { binderId: item.id })}
            onLongPress={() => showActions(item)}
          >
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>{item.name}</Text>
              <Text style={styles.rowSub}>
                {item.layout} · {layoutSpec(item.layout).slotsPerPage} pockets/page
              </Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
        )}
      />

      <BinderFormModal
        visible={creating}
        title="New binder"
        submitLabel="Create"
        onClose={() => setCreating(false)}
        onSubmit={async (values) => {
          try {
            await createBinder(db, values);
            setCreating(false);
          } catch (e: unknown) {
            console.warn('[binders] create failed', errorSummary(e));
            Alert.alert("Couldn't create this binder. Please try again.");
          }
        }}
      />
      <BinderFormModal
        visible={renaming !== null}
        title="Rename binder"
        submitLabel="Rename"
        nameOnly
        initialName={renaming?.name ?? ''}
        onClose={() => setRenaming(null)}
        onSubmit={async (values) => {
          if (!renaming) return;
          try {
            await updateBinder(db, renaming.id, { name: values.name });
            setRenaming(null);
          } catch (e: unknown) {
            console.warn('[binders] rename failed', errorSummary(e));
            Alert.alert("Couldn't rename this binder. Please try again.");
          }
        }}
      />
      <OptionSheet sheet={sheet} onClose={() => setSheet(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f5f5' },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  headerAction: { fontSize: 15, color: '#e3350d', fontWeight: '600' },
  gearIcon: { fontSize: 22, color: '#e3350d' },
  addButton: { fontSize: 22, color: '#e3350d' },
  list: { padding: 12, gap: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 10,
    padding: 16,
  },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 16, fontWeight: '600' },
  rowSub: { fontSize: 13, color: '#888' },
  chevron: { fontSize: 22, color: '#bbb' },
  empty: { alignItems: 'center', marginTop: 80, gap: 6 },
  emptyTitle: { fontSize: 17, fontWeight: '600', color: '#555' },
  emptyBody: { fontSize: 14, color: '#999' },
});
