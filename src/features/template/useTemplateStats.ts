import { useCallback, useEffect, useState } from 'react';
import { Alert } from 'react-native';

import { db } from '../../db/client';
import { refreshCardPrices } from '../../db/priceService';
import {
  getDisplayCurrency,
  getRate,
  refreshRates,
  setDisplayCurrency,
  SUPPORTED_CURRENCIES,
} from '../../db/ratesService';
import { loadTemplateStats, type TemplateStatsData } from '../../db/templateStatsService';
import { errorSummary } from '../../lib/errorSummary';
import { createSerialQueue } from '../../lib/serialQueue';
import { createThrottle } from '../../lib/throttle';

export interface PriceProgress {
  done: number;
  total: number;
}

export interface TemplateStatsView {
  data: TemplateStatsData | null;
  /** The first load threw; nothing to show. */
  loadFailed: boolean;
  /** True from the start of the price run until it ends. */
  updatingPrices: boolean;
  progress: PriceProgress | null;
  /** The price run stopped on failures or threw; stored prices stay on screen. */
  failed: boolean;
  currency: string;
  /** Null when no rate is cached for `currency`: costs then show in USD. */
  rate: number | null;
  pickCurrency: () => void;
}

const RELOAD_INTERVAL_MS = 2000;

/**
 * Template stats from SQLite at once, then a live price refresh for the missing pockets
 * while the screen is open (D19: the only place prices are requested).
 */
export function useTemplateStats(binderId: string): TemplateStatsView {
  const [data, setData] = useState<TemplateStatsData | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [updatingPrices, setUpdatingPrices] = useState(false);
  const [progress, setProgress] = useState<PriceProgress | null>(null);
  const [failed, setFailed] = useState(false);
  const [currency, setCurrency] = useState('USD');
  const [rate, setRate] = useState<number | null>(1);

  const loadCurrency = useCallback(async () => {
    try {
      const displayCurrency = await getDisplayCurrency(db);
      const nextRate = await getRate(db, displayCurrency);
      setCurrency(displayCurrency);
      setRate(nextRate);
    } catch (e) {
      console.warn('[template] currency load failed', errorSummary(e));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const isCancelled = () => cancelled;
    // Reloads also sync pockets (a write), so they run one at a time and in order.
    const enqueue = createSerialQueue();
    const shouldReload = createThrottle(RELOAD_INTERVAL_MS);

    const reload = () =>
      enqueue(async () => {
        if (cancelled) return;
        try {
          const next = await loadTemplateStats(db, binderId);
          if (!cancelled) setData(next);
        } catch (e) {
          console.warn('[template] stats reload failed', errorSummary(e));
        }
      });

    void (async () => {
      let initial: TemplateStatsData;
      try {
        initial = await enqueue(() => loadTemplateStats(db, binderId));
      } catch (e) {
        console.warn('[template] stats load failed', errorSummary(e));
        if (!cancelled) setLoadFailed(true);
        return;
      }
      if (cancelled) return;
      setData(initial);
      await loadCurrency();

      // Rates only affect display, so the price run doesn't wait for them; a failure keeps the
      // cached ones.
      void refreshRates(db)
        .then(async (changed) => {
          if (changed && !cancelled) await loadCurrency();
        })
        .catch((e: unknown) => console.warn('[template] rates refresh failed', errorSummary(e)));

      if (cancelled || initial.priceTargets.length === 0) return;
      setUpdatingPrices(true);
      try {
        const result = await refreshCardPrices(db, initial.priceTargets, {
          isCancelled,
          onProgress: (done, total) => {
            if (!cancelled) setProgress({ done, total });
          },
          onBatchWritten: () => {
            if (shouldReload()) void reload();
          },
        });
        if (result.status === 'stopped' && !cancelled) setFailed(true);
      } catch (e) {
        console.warn('[template] price refresh failed', errorSummary(e));
        if (!cancelled) setFailed(true);
      }
      if (cancelled) return;
      // The throttle may have skipped the last batch's reload.
      shouldReload(true);
      await reload();
      if (!cancelled) {
        setUpdatingPrices(false);
        setProgress(null);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [binderId, loadCurrency]);

  const pickCurrency = useCallback(() => {
    Alert.alert('Show prices in', undefined, [
      ...SUPPORTED_CURRENCIES.map((code) => ({
        text: code,
        onPress: () => {
          void setDisplayCurrency(db, code)
            .then(loadCurrency)
            .catch((e: unknown) => console.warn('[template] currency save failed', errorSummary(e)));
        },
      })),
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  }, [loadCurrency]);

  return { data, loadFailed, updatingPrices, progress, failed, currency, rate, pickCurrency };
}
