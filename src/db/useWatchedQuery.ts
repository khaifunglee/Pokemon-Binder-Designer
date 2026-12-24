import { getTableName, type Table } from 'drizzle-orm';
import { addDatabaseChangeListener } from 'expo-sqlite';
import { useEffect, useState, type DependencyList } from 'react';

import { createCoalescer } from '../lib/coalesce';
import { errorSummary } from '../lib/errorSummary';

/** Long enough to cover one transaction's events, short enough to feel immediate. */
const WAIT_MS = 50;
const MAX_WAIT_MS = 500;
/** One shared array, so `data` keeps its identity until the first read. */
const NO_ROWS: never[] = [];

/**
 * A live query that differs from drizzle's useLiveQuery in two ways:
 * - it re-runs when ANY of `tables` changes, not only the FROM table (moving a page
 *   changes `pages` alone, which a slots query would never hear about);
 * - a burst of change events (one per row) becomes one re-run, so a 3,000-pocket
 *   re-sort costs one query instead of 3,000.
 */
export function useWatchedQuery<Row>(
  query: PromiseLike<Row[]>,
  tables: readonly Table[],
  deps: DependencyList,
): Row[] {
  return useWatchedQueryState(query, tables, deps).data;
}

/** useWatchedQuery for screens that must tell "not read yet" from "no rows". */
export function useWatchedQueryState<Row>(
  query: PromiseLike<Row[]>,
  tables: readonly Table[],
  deps: DependencyList,
): { data: Row[]; loaded: boolean } {
  // null until the first read lands.
  const [data, setData] = useState<Row[] | null>(null);

  useEffect(() => {
    let active = true;
    const watched = new Set(tables.map((table) => getTableName(table)));
    const load = () => {
      query.then(
        (rows) => {
          if (active) setData(rows);
        },
        (e: unknown) => console.warn('[db] watched query failed', errorSummary(e)),
      );
    };
    load();
    const coalescer = createCoalescer(load, { waitMs: WAIT_MS, maxWaitMs: MAX_WAIT_MS });
    const subscription = addDatabaseChangeListener(({ tableName }) => {
      if (watched.has(tableName)) coalescer.request();
    });
    return () => {
      active = false;
      subscription.remove();
      coalescer.cancel();
    };
    // The caller's deps decide when the query itself changes, as with useLiveQuery.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data: data ?? NO_ROWS, loaded: data !== null };
}
