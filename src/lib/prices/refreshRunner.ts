import { createFailureStreak, createThrottle } from '../throttle';

/** What one batch request did: ids whose prices were stored, and ids that failed. */
export interface PriceBatchResult {
  fetched: number;
  failed: number;
}

export interface PriceRefreshState {
  /** True from start() until the final reload has finished. */
  running: boolean;
  /** Ids settled so far, including ids another run was already fetching. */
  done: number;
  /** Ids this run refreshes (after selectStale). */
  total: number;
  /** A batch threw, two batches in a row mostly failed, or the last batch mostly failed. */
  failed: boolean;
}

/**
 * Ids whose batch is being fetched, mapped to that batch settling (true when it failed). Share one map between
 * runners (e.g. a re-opened screen) so a batch still in flight is waited for, not re-fetched.
 */
export type InFlightPriceIds = Map<string, Promise<boolean>>;

export interface PriceRefreshRunnerDeps {
  /**
   * Fetch and store prices for one batch. Deliberately not abortable: a cancelled run lets
   * its in-flight batch finish writing so the next run can wait for it instead of re-fetching.
   */
  refresh: (ids: string[]) => Promise<PriceBatchResult>;
  /** Re-read whatever the screen shows. Coalesced during the run; the final one is awaited. */
  reload: () => Promise<void> | void;
  batchSize: number;
  coalesceMs: number;
  /** Narrow the ids to those that need a fetch (e.g. past the price TTL). Default: all. */
  selectStale?: (ids: string[]) => Promise<string[]>;
  inFlight?: InFlightPriceIds;
  /** Called on every state change until the run ends or is cancelled. */
  onChange?: (state: PriceRefreshState) => void;
  /** A batch, selectStale or the final reload threw. The runner never logs; the caller decides how. */
  onError?: (e: unknown) => void;
  clock?: () => number;
}

export interface PriceRefreshRunner {
  /** Cancels any current run and starts a new one; resolves when it ends or is cancelled. */
  start(ids: string[]): Promise<void>;
  /** Stops further batches, reloads and onChange calls. An in-flight batch still writes. */
  cancel(): void;
  state(): PriceRefreshState;
}

/** A batch with at least this share of failed ids counts as failed (partial outages still trip the stop). */
export const FAILED_BATCH_RATIO = 0.5;
/** Consecutive failed batches that stop the run, so requests don't keep hitting a dead connection. */
export const FAILED_BATCH_STREAK = 2;

export function isFailedBatch(result: PriceBatchResult, batchLength: number): boolean {
  return batchLength > 0 && result.failed / batchLength >= FAILED_BATCH_RATIO;
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

const IDLE: PriceRefreshState = { running: false, done: 0, total: 0, failed: false };

/**
 * The price-refresh loop behind a stats screen: batches, cancel, coalesced reloads, one
 * final reload and a failure flag. I/O comes in through deps, so it is unit-tested here and
 * shared by template stats and collection-binder prices.
 */
export function createPriceRefreshRunner(deps: PriceRefreshRunnerDeps): PriceRefreshRunner {
  const inFlight: InFlightPriceIds = deps.inFlight ?? new Map();
  let current: PriceRefreshState = IDLE;
  // Each run gets a token; cancel() or a new start() replaces it, which stops the old loop.
  let activeRun: object | null = null;

  async function run(token: object, ids: string[]): Promise<void> {
    const isActive = () => activeRun === token;
    const emit = (next: PriceRefreshState) => {
      if (!isActive()) return;
      current = next;
      deps.onChange?.(next);
    };
    const shouldReload = createThrottle(deps.coalesceMs, deps.clock);
    let state: PriceRefreshState = { running: true, done: 0, total: 0, failed: false };
    emit(state);

    const fail = (e: unknown) => {
      deps.onError?.(e);
      state = { ...state, failed: true };
      emit(state);
    };

    let total: number | null = null;
    try {
      const unique = [...new Set(ids)];
      const stale = deps.selectStale ? await deps.selectStale(unique) : unique;
      if (!isActive()) return;
      total = stale.length;
      state = { ...state, total };
      emit(state);

      // Ids an earlier run is still fetching: wait for that batch rather than fetch again.
      const waits = new Map<Promise<boolean>, number>();
      const own: string[] = [];
      for (const id of stale) {
        const pending = inFlight.get(id);
        if (pending) waits.set(pending, (waits.get(pending) ?? 0) + 1);
        else own.push(id);
      }

      const streak = createFailureStreak(FAILED_BATCH_STREAK);
      let lastBatchFailed = false;
      for (const batch of chunk(own, deps.batchSize)) {
        if (!isActive()) return;
        const request = deps.refresh(batch);
        const settled = request.then(
          (result) => isFailedBatch(result, batch.length),
          () => true,
        );
        for (const id of batch) inFlight.set(id, settled);
        let result: PriceBatchResult;
        try {
          result = await request;
        } finally {
          for (const id of batch) if (inFlight.get(id) === settled) inFlight.delete(id);
        }
        if (!isActive()) return;
        if (shouldReload()) {
          // A reload that throws or rejects must not escape the loop as an unhandled rejection.
          try {
            const pendingReload = deps.reload();
            if (pendingReload) void pendingReload.catch((e: unknown) => deps.onError?.(e));
          } catch (e) {
            deps.onError?.(e);
          }
        }
        state = { ...state, done: state.done + result.fetched + result.failed };
        emit(state);
        lastBatchFailed = isFailedBatch(result, batch.length);
        if (lastBatchFailed) streak.fail();
        else streak.succeed();
        if (streak.tripped()) break;
      }
      // A failed final batch means the connection is down even if the streak never tripped.
      if (lastBatchFailed) {
        state = { ...state, failed: true };
        emit(state);
      }

      for (const [pending, count] of waits) {
        const batchFailed = await pending;
        if (!isActive()) return;
        // Those ids still lack fresh prices, so this run must not report success.
        state = { ...state, done: state.done + count, failed: state.failed || batchFailed };
        emit(state);
      }
    } catch (e) {
      if (!isActive()) return;
      fail(e);
    }
    if (!isActive()) return;
    // The coalescing may have skipped the last batch's reload. With nothing stale (total 0)
    // the screen is already current.
    if (total !== 0) {
      shouldReload(true);
      try {
        await deps.reload();
      } catch (e) {
        deps.onError?.(e);
      }
    }
    emit({ ...state, running: false });
    if (isActive()) activeRun = null;
  }

  return {
    start(ids) {
      const token = {};
      activeRun = token;
      if (ids.length === 0) return Promise.resolve();
      return run(token, ids);
    },
    cancel() {
      activeRun = null;
      current = IDLE;
    },
    state: () => current,
  };
}
