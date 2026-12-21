import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useLayoutEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';

import type { TemplateStatsData } from '../../db/templateStatsService';
import { displayCost } from '../../lib/currency';
import type { MissingPocket, UnpricedReason } from '../../lib/template/stats';
import { defaultStatsSortKey, sortStatsItems, STATS_SORT_LABELS } from '../../lib/template/statsSort';
import type { StatsSortItem, StatsSortKey } from '../../lib/template/statsSort';
import type { RootStackParamList } from '../../navigation/types';
import { variantLabel } from '../cards/variantLabels';
import { OptionSheet } from '../checklist/OptionSheet';
import type { SheetSpec } from '../checklist/OptionSheet';
import { useTemplateStats, type TemplateStatsView } from './useTemplateStats';

type Props = NativeStackScreenProps<RootStackParamList, 'BinderStats'>;

const UNPRICED_TEXT: Record<UnpricedReason, string> = {
  noChase: 'Star a card to price this pocket',
  notLoaded: 'Price not loaded yet',
  noPrice: 'No TCGplayer price',
};

function dexLabel(dex: number): string {
  return `#${String(dex).padStart(3, '0')}`;
}

interface RowText {
  title: string;
  detail: string | null;
}

function rowText(entry: MissingPocket, data: TemplateStatsData): RowText {
  const { key } = entry;
  const info = entry.priceCardId !== null ? data.cardInfo.get(entry.priceCardId) : undefined;
  if (key.kind === 'dex') {
    const species = data.speciesNameByDex.get(key.dex) ?? '';
    return {
      title: `${dexLabel(key.dex)} ${species}`.trim(),
      detail: info ? `${info.name} · ${info.setName} ${info.number}` : null,
    };
  }
  if (key.kind === 'card') {
    const title = info ? `#${info.number} ${info.name}` : key.cardId;
    const parts: string[] = [];
    // Master-set pockets are per variant; complete-set and artist pockets have none.
    if (key.variant !== null) parts.push(variantLabel(key.variant));
    if (data.scopeType === 'artist' && info) parts.push(info.setName);
    return { title, detail: parts.length > 0 ? parts.join(' · ') : null };
  }
  return { title: '', detail: null };
}

/** What the sort reads for one missing pocket; Pokédex pockets carry their species number. */
function sortItemFor(entry: MissingPocket, data: TemplateStatsData): StatsSortItem {
  const info = entry.priceCardId !== null ? data.cardInfo.get(entry.priceCardId) : undefined;
  const dexNumber = entry.key.kind === 'dex' ? entry.key.dex : (info?.dexNumber ?? null);
  const name =
    entry.key.kind === 'dex' ? (data.speciesNameByDex.get(entry.key.dex) ?? '') : (info?.name ?? '');
  return {
    priceUsd: entry.priceUsd,
    setReleaseDate: info?.releaseDate ?? '',
    setId: info?.setId ?? '',
    // Pockets without a card yet (no chase card) sort after the rest of their set by pocket order.
    number: info?.number ?? String(entry.ordinal),
    dexNumber,
    name,
  };
}

function StatsHeader({ view, data }: { view: TemplateStatsView; data: TemplateStatsData }) {
  const { stats } = data;
  const { currency, rate, progress, failed, updatingPrices } = view;
  const missingCount = stats.missing.length;
  const isComplete = stats.countedPockets > 0 && missingCount === 0;
  const hasPrices = stats.pricedMissing > 0;
  const oldestDate = stats.oldestPriceAt?.toLocaleDateString() ?? null;

  // A scope with no pockets (e.g. a set whose cards haven't synced) has nothing to count;
  // "0 / 0 pockets" read like a bug.
  if (stats.countedPockets === 0) {
    return (
      <View style={styles.header}>
        <Text style={styles.emptyHeadline}>Nothing in this scope yet</Text>
      </View>
    );
  }

  if (isComplete) {
    return (
      <View style={styles.header}>
        <Text style={styles.headline}>
          Complete! {stats.ownedPockets} / {stats.countedPockets} pockets
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.header}>
      <Text style={styles.headline}>
        {stats.ownedPockets} / {stats.countedPockets} pockets · {stats.percent}%
      </Text>
      {hasPrices ? (
        <>
          <Text style={styles.cost}>{displayCost(stats.costUsd, currency, rate)} to complete</Text>
          {stats.pricedMissing < missingCount && (
            <Text style={styles.sub}>
              ({stats.pricedMissing} of {missingCount} missing pockets priced)
            </Text>
          )}
          <Text style={styles.sub}>TCGplayer market estimate, updated {oldestDate}</Text>
        </>
      ) : (
        // While prices load the progress line stands in for "No prices yet".
        !updatingPrices && <Text style={styles.sub}>No prices yet</Text>
      )}
      {progress !== null ? (
        <Text style={styles.sub}>
          Updating prices {progress.done} / {progress.total}
        </Text>
      ) : (
        updatingPrices && <ActivityIndicator style={styles.spinner} />
      )}
      {failed && (
        <Text style={styles.failure}>
          {oldestDate !== null
            ? `Couldn't update prices. Showing prices from ${oldestDate}.`
            : "Couldn't update prices."}
        </Text>
      )}
    </View>
  );
}

export function TemplateStatsScreen({ route, navigation }: Props) {
  const { binderId } = route.params;
  const view = useTemplateStats(binderId);
  const { data, currency, rate, pickCurrency } = view;
  // null until the user picks one, so the default can follow the scope once the data has loaded.
  const [pickedSortKey, setSortKey] = useState<StatsSortKey | null>(null);
  const sortKey = pickedSortKey ?? defaultStatsSortKey(data?.scopeType ?? null);
  const [sortSheet, setSortSheet] = useState<SheetSpec | null>(null);
  const sortedMissing = useMemo(
    () => (data === null ? [] : sortStatsItems(data.stats.missing, sortKey, (entry) => sortItemFor(entry, data))),
    [data, sortKey],
  );
  const sortLabel = STATS_SORT_LABELS.find(([key]) => key === sortKey)?.[1] ?? '';

  useLayoutEffect(() => {
    navigation.setOptions({
      title: 'Completion',
      headerRight: () => (
        <Pressable onPress={pickCurrency} hitSlop={10}>
          <Text style={styles.currencyBtn}>{currency}</Text>
        </Pressable>
      ),
    });
  }, [navigation, currency, pickCurrency]);

  if (data === null) {
    return (
      <View style={styles.center}>
        {view.loadFailed ? (
          <Text style={styles.hint}>Could not load stats.</Text>
        ) : (
          <ActivityIndicator />
        )}
        <OptionSheet sheet={view.currencySheet} onClose={view.closeCurrencySheet} />
      </View>
    );
  }

  return (
    <>
      <FlatList
        style={styles.list}
        data={sortedMissing}
        keyExtractor={(entry) => entry.slotId}
        ListHeaderComponent={
          <>
            <StatsHeader view={view} data={data} />
            {data.stats.missing.length > 0 && (
              <View style={styles.sectionRow}>
                <Text style={styles.sectionTitleText}>Missing</Text>
                <Pressable
                  hitSlop={8}
                  accessibilityRole="button"
                  onPress={() =>
                    setSortSheet({
                      title: 'Sort missing cards by',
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
            )}
          </>
        }
        renderItem={({ item }) => {
          const { title, detail } = rowText(item, data);
          const priced = item.priceUsd !== null;
          return (
            <View style={styles.row}>
              <View style={styles.rowText}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                  {title}
                </Text>
                {detail !== null && (
                  <Text style={styles.rowDetail} numberOfLines={1}>
                    {detail}
                  </Text>
                )}
              </View>
              <Text style={priced ? styles.rowPrice : styles.rowUnpriced}>
                {item.priceUsd !== null
                  ? displayCost(item.priceUsd, currency, rate)
                  : UNPRICED_TEXT[item.unpricedReason ?? 'noPrice']}
              </Text>
            </View>
          );
        }}
      />
      <OptionSheet sheet={view.currencySheet} onClose={view.closeCurrencySheet} />
      <OptionSheet sheet={sortSheet} onClose={() => setSortSheet(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  list: { backgroundColor: '#fff' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  hint: { color: '#999', textAlign: 'center', lineHeight: 20 },
  currencyBtn: { color: '#e3350d', fontWeight: '700', fontSize: 15 },
  header: { padding: 20, gap: 6 },
  headline: { fontSize: 20, fontWeight: '800', color: '#2e7d32' },
  emptyHeadline: { fontSize: 16, color: '#999' },
  cost: { fontSize: 16, fontWeight: '600', marginTop: 4 },
  sub: { fontSize: 13, color: '#777' },
  failure: { fontSize: 13, color: '#c62828' },
  spinner: { alignSelf: 'flex-start' },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#f5f5f5',
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  sectionTitleText: { fontSize: 14, fontWeight: '700' },
  sortButton: { fontSize: 13, color: '#e3350d', fontWeight: '600' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 7,
    gap: 8,
  },
  rowText: { flex: 1 },
  rowTitle: { fontSize: 13, color: '#333' },
  rowDetail: { fontSize: 12, color: '#999' },
  rowPrice: {
    fontSize: 12,
    color: '#78909c',
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  rowUnpriced: { fontSize: 12, color: '#aaa', textAlign: 'right', maxWidth: 150 },
});
