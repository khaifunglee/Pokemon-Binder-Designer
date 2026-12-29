import { useNavigation } from '@react-navigation/native';
import { count } from 'drizzle-orm';
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  createBinder,
  placedCardCountsQuery,
  deleteBinder,
  duplicateBinder,
  updateBinder,
} from '../../db/binders';
import { getSetting, setSetting } from '../../db/appSettings';
import { db } from '../../db/client';
import { binders, collection, pages, slots } from '../../db/schema';
import { getTemplateState } from '../../db/templateService';
import type { BinderRow } from '../../db/schema';
import { useWatchedQuery } from '../../db/useWatchedQuery';
import { binderSubtitle, listForHome, summaryLine } from '../../lib/binder/homeList';
import { layoutSpec } from '../../lib/binder/layout';
import { errorSummary } from '../../lib/errorSummary';
import { SEARCH_INPUT_MAX_LENGTH } from '../../lib/search';
import {
  HOME_FILTER_KEY,
  HOME_SORT_KEY,
  parseHomeFilter,
  parseHomeSort,
} from '../../lib/settings';
import type { HomeFilter, HomeSort } from '../../lib/settings';
import { OptionSheet } from '../checklist/OptionSheet';
import type { SheetSpec } from '../checklist/OptionSheet';
import { BinderFormModal } from './BinderFormModal';
import { isFlexibleTemplateBinder } from '../../db/binderGuards';
import { strategyLabelsFor } from './strategyLabels';
import { SyncStatusLine } from '../catalogue/SyncStatusLine';
import { alertFailure } from '../alerts';
import { showFailure } from '../template/showFailure';
import { exportBinderCsv } from '../export/exportCsv';

const FILTER_CHOICES: readonly (readonly [HomeFilter, string])[] = [
  ['all', 'All'],
  ['template', 'Template'],
  ['collection', 'Collection'],
];

const SORT_CHOICES: readonly (readonly [HomeSort, string])[] = [
  ['modified', 'Last modified'],
  ['created', 'Date created'],
  ['name', 'Name (A–Z)'],
];

export function BinderListScreen() {
  const navigation = useNavigation();
  // Sorting happens in memory (listForHome), so a sort change needs no new query.
  // useWatchedQuery, not useLiveQuery: an import, restore or re-sort writes thousands of rows
  // (one change event each) while this screen stays mounted underneath.
  const data = useWatchedQuery(db.select().from(binders), [binders], []);
  // One COUNT over the collection; a card + variant is one row.
  const ownedCountRows = useWatchedQuery(
    db.select({ owned: count() }).from(collection),
    [collection],
    [],
  );
  const ownedCount = ownedCountRows[0]?.owned ?? 0;
  // One grouped COUNT over filled pockets, not a query per row.
  const placedRows = useWatchedQuery(placedCardCountsQuery(db), [slots, pages], []);
  const placedByBinder = useMemo(
    () => new Map(placedRows.map((row) => [row.binderId, row.placed])),
    [placedRows],
  );
  const [filter, setFilter] = useState<HomeFilter>('all');
  const [sort, setSort] = useState<HomeSort>('modified');
  const [query, setQuery] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [savedFilter, savedSort] = await Promise.all([
          getSetting(db, HOME_FILTER_KEY),
          getSetting(db, HOME_SORT_KEY),
        ]);
        if (cancelled) return;
        setFilter(parseHomeFilter(savedFilter));
        setSort(parseHomeSort(savedSort));
      } catch (e) {
        // Defaults are fine; the preference just isn't restored.
        console.warn('[home] could not read list preferences', errorSummary(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const savePreference = (key: string, value: string) => {
    setSetting(db, key, value).catch((e: unknown) => {
      console.warn('[home] could not save list preference', errorSummary(e));
      Alert.alert("Couldn't remember this choice. Please try again.");
    });
  };
  const chooseFilter = (next: HomeFilter) => {
    setFilter(next);
    savePreference(HOME_FILTER_KEY, next);
  };
  const chooseSort = (next: HomeSort) => {
    setSort(next);
    savePreference(HOME_SORT_KEY, next);
  };
  const shownBinders = useMemo(
    () => listForHome(data, { filter, sort, query }),
    [data, filter, sort, query],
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
          <Pressable
            onPress={chooseKind}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="New binder"
          >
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
        onPress: () =>
          void deleteBinder(db, binder.id).catch((e: unknown) =>
            alertFailure('[binders] delete failed', 'Binder not deleted', e),
          ),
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

  // OptionSheet, not Alert: Android drops alert buttons past the third. OptionSheet runs an
  // option after it has closed, so options can open another modal directly.
  const showTemplateActions = (binder: BinderRow) => {
    setSheet({
      title: binder.name,
      options: [
        { label: 'Rename', onPress: () => setRenaming(binder) },
        { label: 'Import to collection only…', onPress: () => navigation.navigate('Import') },
        isFlexibleTemplateBinder(binder)
          ? { label: 'Physical re-sort…', onPress: () => showResortStrategies(binder) }
          : { label: 'Restore order', onPress: () => void restoreTemplateOrder(binder) },
        { label: 'Export as CSV', onPress: () => void exportBinderCsv(binder) },
        { label: 'Delete', destructive: true, onPress: () => confirmDelete(binder) },
      ],
    });
  };

  const showResortStrategies = (binder: BinderRow) => {
    setSheet({
      title: 'Re-sort your physical binder by',
      options: strategyLabelsFor(isFlexibleTemplateBinder(binder)).map(([strategy, label]) => ({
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
        { label: 'Rename', onPress: () => setRenaming(binder) },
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
          onPress: () => showResortStrategies(binder),
        },
        { label: 'Export as CSV', onPress: () => void exportBinderCsv(binder) },
        {
          label: 'Duplicate',
          onPress: async () => {
            try {
              await duplicateBinder(db, binder.id);
            } catch (e: unknown) {
              alertFailure('[binders] duplicate failed', "Couldn't duplicate this binder", e);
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
      <Text style={styles.summary}>{summaryLine(data.length, ownedCount)}</Text>
      <TextInput
        style={styles.search}
        placeholder="Search binders by name"
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
        maxLength={SEARCH_INPUT_MAX_LENGTH}
        clearButtonMode="while-editing"
      />
      <View style={styles.controls}>
        <View style={styles.segments}>
          {FILTER_CHOICES.map(([value, label]) => (
            <Pressable
              key={value}
              style={[styles.segment, filter === value && styles.segmentOn]}
              onPress={() => chooseFilter(value)}
              accessibilityRole="button"
              accessibilityState={{ selected: filter === value }}
            >
              <Text style={[styles.segmentText, filter === value && styles.segmentTextOn]}>{label}</Text>
            </Pressable>
          ))}
        </View>
        <Pressable
          onPress={() =>
            setSheet({
              title: 'Sort binders by',
              options: SORT_CHOICES.map(([value, label]) => ({ label, onPress: () => chooseSort(value) })),
            })
          }
          hitSlop={8}
          accessibilityRole="button"
        >
          <Text style={styles.sortButton}>Sort: {SORT_CHOICES.find(([value]) => value === sort)?.[1]} ▾</Text>
        </Pressable>
      </View>
      <FlatList
        data={shownBinders}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(b) => b.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          data.length === 0 ? (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>No binders yet</Text>
              <Text style={styles.emptyBody}>Tap ＋ to create your first binder.</Text>
            </View>
          ) : (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>No binders match</Text>
              <Text style={styles.emptyBody}>Change the filter or the search.</Text>
            </View>
          )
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
                {binderSubtitle(
                  item.kind,
                  item.layout,
                  placedByBinder.get(item.id) ?? 0,
                  layoutSpec(item.layout).slotsPerPage,
                )}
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
            alertFailure('[binders] create failed', "Couldn't create this binder", e, 'Please try again.');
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
  summary: { fontSize: 13, color: '#666', paddingHorizontal: 16, paddingTop: 10 },
  search: {
    marginHorizontal: 12,
    marginTop: 8,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 15,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingTop: 8,
  },
  segments: { flexDirection: 'row', borderRadius: 8, borderWidth: 1, borderColor: '#ddd', overflow: 'hidden' },
  segment: { paddingHorizontal: 10, paddingVertical: 6, backgroundColor: '#fff' },
  segmentOn: { backgroundColor: '#e3350d' },
  segmentText: { fontSize: 13, color: '#555' },
  segmentTextOn: { color: '#fff', fontWeight: '600' },
  sortButton: { fontSize: 13, color: '#e3350d', fontWeight: '600' },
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
