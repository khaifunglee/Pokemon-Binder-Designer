import { useCallback, useEffect, useState } from 'react';
import { db, type Db } from '../../db/client';
import {
  DEFAULT_BATCH_SIZE,
  findStalePriceIds,
  priceRequestsInFlight,
  refreshPriceBatch,
} from '../../db/priceService';
import {
  getDisplayCurrency,
  getRate,
  refreshRates,
  setDisplayCurrency,
  SUPPORTED_CURRENCIES,
} from '../../db/ratesService';
import { errorSummary } from '../../lib/errorSummary';
import { createPriceRefreshRunner } from '../../lib/prices/refreshRunner';
import { createSerialQueue } from '../../lib/serialQueue';
import type { SheetSpec } from '../checklist/OptionSheet';

export interface PriceProgress {
  done: number;
  total: number;
}

export interface PricedDataView<T> {
  data: T | null;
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
  /** The currency picker; the screen renders it in an OptionSheet. */
  currencySheet: SheetSpec | null;
  closeCurrencySheet: () => void;
}

const RELOAD_INTERVAL_MS = 2000;

async function readSavedCurrency(): Promise<{ currency: string; rate: number | null } | null> {
  try {
    const currency = await getDisplayCurrency(db);
    return { currency, rate: await getRate(db, currency) };
  } catch (e) {
    console.warn('[prices] currency load failed', errorSummary(e));
    return null;
  }
}

/**
 * A stats screen's data from SQLite at once, then a live price refresh for `priceTargets(data)`
 * while the screen is open (D19, D46: prices are requested only on stats screens).
 * `load` and `priceTargets` must be module-level functions: the effect depends on binderId only.
 */
export function usePricedData<T>(
  binderId: string,
  load: (db: Db, binderId: string) => Promise<T>,
  priceTargets: (data: T) => string[],
  logTag: string,
): PricedDataView<T> {
  const [data, setData] = useState<T | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [updatingPrices, setUpdatingPrices] = useState(false);
  const [progress, setProgress] = useState<PriceProgress | null>(null);
  const [failed, setFailed] = useState(false);
  const [currency, setCurrency] = useState('USD');
  const [currencySheet, setCurrencySheet] = useState<SheetSpec | null>(null);
  const [rate, setRate] = useState<number | null>(1);

  const loadCurrency = useCallback(async () => {
    const saved = await readSavedCurrency();
    if (saved) {
      setCurrency(saved.currency);
      setRate(saved.rate);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    // Reloads also sync pockets (a write), so they run one at a time and in order.
    const enqueue = createSerialQueue();

    // At most one reload waits in the queue: it reads the latest state when it runs, so a
    // second queued one would repeat the same work.
    let queuedReload: Promise<void> | null = null;
    const reload = (): Promise<void> => {
      if (queuedReload) return queuedReload;
      queuedReload = enqueue(async () => {
        queuedReload = null;
        if (cancelled) return;
        try {
          const next = await load(db, binderId);
          if (!cancelled) setData(next);
        } catch (e) {
          console.warn(`${logTag} reload failed`, errorSummary(e));
        }
      });
      return queuedReload;
    };

    const runner = createPriceRefreshRunner({
      refresh: (ids) => refreshPriceBatch(db, ids),
      reload,
      batchSize: DEFAULT_BATCH_SIZE,
      coalesceMs: RELOAD_INTERVAL_MS,
      selectStale: (ids) => findStalePriceIds(db, ids),
      inFlight: priceRequestsInFlight,
      onChange: (state) => {
        if (cancelled) return;
        setUpdatingPrices(state.running);
        // No progress line until the first batch lands, and none once the run has ended.
        setProgress(state.running && state.done > 0 ? { done: state.done, total: state.total } : null);
        setFailed(state.failed);
      },
      onError: (e) => console.warn(`${logTag} price refresh failed`, errorSummary(e)),
    });

    void (async () => {
      let initial: T;
      try {
        initial = await enqueue(() => load(db, binderId));
      } catch (e) {
        console.warn(`${logTag} load failed`, errorSummary(e));
        if (!cancelled) setLoadFailed(true);
        return;
      }
      if (cancelled) return;
      // Currency goes into state together with the data so no first render shows USD for a
      // user who picked another currency.
      const saved = await readSavedCurrency();
      if (cancelled) return;
      if (saved) {
        setCurrency(saved.currency);
        setRate(saved.rate);
      }
      setData(initial);

      // Rates only affect display, so the price run doesn't wait for them; a failure keeps the
      // cached ones.
      void refreshRates(db)
        .then(async (changed) => {
          if (changed && !cancelled) await loadCurrency();
        })
        .catch((e: unknown) => console.warn(`${logTag} rates refresh failed`, errorSummary(e)));

      if (cancelled) return;
      await runner.start(priceTargets(initial));
    })();

    return () => {
      cancelled = true;
      runner.cancel();
    };
  }, [binderId, loadCurrency]); // eslint-disable-line react-hooks/exhaustive-deps -- load/priceTargets/logTag are stable by contract

  const pickCurrency = useCallback(() => {
    // OptionSheet, not Alert: Android drops alert buttons past the third.
    setCurrencySheet({
      title: 'Show prices in',
      options: SUPPORTED_CURRENCIES.map((code) => ({
        label: code,
        onPress: () => {
          void setDisplayCurrency(db, code)
            .then(loadCurrency)
            .catch((e: unknown) => console.warn(`${logTag} currency save failed`, errorSummary(e)));
        },
      })),
    });
  }, [loadCurrency, logTag]);

  const closeCurrencySheet = useCallback(() => setCurrencySheet(null), []);

  return {
    data,
    loadFailed,
    updatingPrices,
    progress,
    failed,
    currency,
    rate,
    pickCurrency,
    currencySheet,
    closeCurrencySheet,
  };
}
