import { ActivityIndicator, StyleSheet, Text } from 'react-native';

import { PRICE_TTL_MS } from '../../db/ingest';
import { showsOldPriceNote } from '../../lib/prices/freshness';
import type { PriceProgress } from './usePricedData';

interface Props {
  updatingPrices: boolean;
  progress: PriceProgress | null;
  failed: boolean;
  /** When the oldest stored price shown was fetched, if any. */
  oldestPriceAt: Date | null;
}

/** The price run's progress (or a spinner before the first batch) and its failure line. */
export function PriceStatusLines({ updatingPrices, progress, failed, oldestPriceAt }: Props) {
  const oldestDate = oldestPriceAt?.toLocaleDateString() ?? null;
  const old = showsOldPriceNote(oldestPriceAt, new Date(), PRICE_TTL_MS, {
    refreshing: updatingPrices,
    failed,
  });
  return (
    <>
      {progress !== null ? (
        <Text style={styles.sub}>
          Updating prices… {progress.done} of {progress.total}
        </Text>
      ) : (
        updatingPrices && <ActivityIndicator style={styles.spinner} />
      )}
      {old && <Text style={styles.sub}>Some prices are from {oldestDate}.</Text>}
      {failed && (
        <Text style={styles.failure}>
          {oldestDate !== null
            ? `Couldn't update prices. Showing prices from ${oldestDate}.`
            : "Couldn't update prices."}
        </Text>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  sub: { fontSize: 13, color: '#777' },
  failure: { fontSize: 13, color: '#c62828' },
  spinner: { alignSelf: 'flex-start' },
});
