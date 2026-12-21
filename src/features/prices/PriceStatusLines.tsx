import { ActivityIndicator, StyleSheet, Text } from 'react-native';

import type { PriceProgress } from './usePricedData';

interface Props {
  updatingPrices: boolean;
  progress: PriceProgress | null;
  failed: boolean;
  /** Locale date of the oldest stored price shown, if any. */
  oldestDate: string | null;
}

/** The price run's progress (or a spinner before the first batch) and its failure line. */
export function PriceStatusLines({ updatingPrices, progress, failed, oldestDate }: Props) {
  return (
    <>
      {progress !== null ? (
        <Text style={styles.sub}>
          Updating prices… {progress.done} of {progress.total}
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
    </>
  );
}

const styles = StyleSheet.create({
  sub: { fontSize: 13, color: '#777' },
  failure: { fontSize: 13, color: '#c62828' },
  spinner: { alignSelf: 'flex-start' },
});
