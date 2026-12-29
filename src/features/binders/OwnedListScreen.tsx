import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useLayoutEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { loadOwnedList, type OwnedListData } from '../../db/statsService';
import { ownedBySet, ownedSortItem, ownedValue } from '../../lib/binder/ownedList';
import type { OwnedRow } from '../../lib/binder/ownedList';
import { displayCost } from '../../lib/currency';
import { sortStatsItems, STATS_SORT_LABELS } from '../../lib/template/statsSort';
import type { StatsSortKey } from '../../lib/template/statsSort';
import type { RootStackParamList } from '../../navigation/types';
import { variantLabel } from '../cards/variantLabels';
import { OptionSheet } from '../checklist/OptionSheet';
import type { SheetSpec } from '../checklist/OptionSheet';
import { PriceStatusLines } from '../prices/PriceStatusLines';
import { usePricedData } from '../prices/usePricedData';

type Props = NativeStackScreenProps<RootStackParamList, 'BinderStats'>;

// Module-level so the hook's effect depends on binderId only.
function ownedPriceTargets(data: OwnedListData): string[] {
  return data.priceTargets;
}

/** Collection binders have no checklist to complete; this lists what the pockets hold, with prices (D46). */
export function OwnedListScreen({ route, navigation }: Props) {
  const { binderId } = route.params;
  const view = usePricedData(binderId, loadOwnedList, ownedPriceTargets, '[owned]');
  const { data, currency, rate, pickCurrency, updatingPrices, progress, failed } = view;
  const [sortKey, setSortKey] = useState<StatsSortKey>('set-number');
  const [sortSheet, setSortSheet] = useState<SheetSpec | null>(null);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: 'Cards',
      headerRight: () => (
        <Pressable onPress={pickCurrency} hitSlop={10}>
          <Text style={styles.currencyBtn}>{currency}</Text>
        </Pressable>
      ),
    });
  }, [navigation, currency, pickCurrency]);

  const rows = data?.rows ?? null;
  const sections = useMemo(() => (rows ? ownedBySet(rows) : []), [rows]);
  const sortedRows = useMemo(
    () => (rows && sortKey !== 'set-number' ? sortStatsItems(rows, sortKey, ownedSortItem) : []),
    [rows, sortKey],
  );
  const value = useMemo(() => (rows ? ownedValue(rows) : null), [rows]);
  const sortLabel = STATS_SORT_LABELS.find(([key]) => key === sortKey)?.[1] ?? '';

  if (view.loadFailed) {
    return (
      <View style={styles.center}>
        <Text style={styles.hint}>Could not load cards.</Text>
      </View>
    );
  }

  if (!rows || !value) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
        <OptionSheet sheet={view.currencySheet} onClose={view.closeCurrencySheet} />
      </View>
    );
  }

  if (rows.length === 0) {
    return (
      <View style={styles.center}>
        <Text style={styles.hint}>No cards in this binder yet.</Text>
        <OptionSheet sheet={view.currencySheet} onClose={view.closeCurrencySheet} />
      </View>
    );
  }

  const oldestDate = value.oldestPriceAt?.toLocaleDateString() ?? null;
  const header = (
    <View>
      <View style={styles.header}>
        <Text style={styles.count}>{rows.length} cards</Text>
        {value.pricedCount > 0 ? (
          <Text style={styles.sub}>
            Estimated value{updatingPrices ? ' (partial)' : ''}: {displayCost(value.totalUsd, currency, rate)} · TCGplayer market prices, as of{' '}
            {oldestDate}
          </Text>
        ) : (
          // While prices load the progress line stands in for "No prices yet".
          !updatingPrices && <Text style={styles.sub}>No prices yet</Text>
        )}
        {value.pricedCount > 0 && value.unpricedCount > 0 && (
          <Text style={styles.sub}>
            {value.unpricedCount === 1 ? '1 card without a price' : `${value.unpricedCount} cards without a price`}
          </Text>
        )}
        <PriceStatusLines
          updatingPrices={updatingPrices}
          progress={progress}
          failed={failed}
          oldestPriceAt={value.oldestPriceAt}
        />
      </View>
      <View style={styles.sortRow}>
        <Pressable
          hitSlop={8}
          accessibilityRole="button"
          onPress={() =>
            setSortSheet({
              title: 'Sort cards by',
              options: STATS_SORT_LABELS.map(([key, label]) => ({
                label,
                onPress: () => setSortKey(key),
              })),
            })
          }
        >
          <Text style={styles.sortButton}>Sort: {sortLabel} ▾</Text>
        </Pressable>
      </View>
    </View>
  );

  return (
    <>
      {sortKey === 'set-number' ? (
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
          renderItem={({ item }) => <OwnedRowView row={item} currency={currency} rate={rate} />}
        />
      ) : (
        <FlatList
          style={styles.list}
          data={sortedRows}
          keyExtractor={(row) => row.slotId}
          ListHeaderComponent={header}
          renderItem={({ item }) => <OwnedRowView row={item} currency={currency} rate={rate} showSetName />}
        />
      )}
      <OptionSheet sheet={view.currencySheet} onClose={view.closeCurrencySheet} />
      <OptionSheet sheet={sortSheet} onClose={() => setSortSheet(null)} />
    </>
  );
}

function OwnedRowView({
  row,
  currency,
  rate,
  showSetName = false,
}: {
  row: OwnedRow;
  currency: string;
  rate: number | null;
  showSetName?: boolean;
}) {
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
      <View style={styles.rowRight}>
        <Text style={styles.rowVariant}>{variantLabel(row.variant)}</Text>
        <Text style={row.priceUsd !== null ? styles.rowPrice : styles.rowUnpriced}>
          {row.priceUsd !== null ? displayCost(row.priceUsd, currency, rate) : '—'}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { backgroundColor: '#fff' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  hint: { color: '#999', textAlign: 'center', lineHeight: 20 },
  currencyBtn: { color: '#e3350d', fontWeight: '700', fontSize: 15 },
  header: { padding: 20, gap: 6, alignItems: 'center' },
  count: { fontSize: 28, fontWeight: '800' },
  sub: { fontSize: 13, color: '#777', textAlign: 'center' },
  sortRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    backgroundColor: '#f5f5f5',
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  sortButton: { fontSize: 13, color: '#e3350d', fontWeight: '600' },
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
  rowRight: { alignItems: 'flex-end' },
  rowVariant: { fontSize: 12, color: '#999' },
  rowPrice: { fontSize: 12, color: '#78909c', fontVariant: ['tabular-nums'] },
  rowUnpriced: { fontSize: 12, color: '#aaa' },
});
