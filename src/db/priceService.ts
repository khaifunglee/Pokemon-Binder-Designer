import { inArray } from 'drizzle-orm';

import { stalePriceIds } from '../lib/prices/freshness';
import {
  FAILED_BATCH_STREAK,
  isFailedBatch,
  type InFlightPriceIds,
  type PriceBatchResult,
} from '../lib/prices/refreshRunner';
import { fetchCardDetailsSettled, type SettledDetails } from '../lib/tcgdex/api';
import type { DexCardDetail } from '../lib/tcgdex/types';
import { createFailureStreak } from '../lib/throttle';
import type { Db } from './client';
import { applyRestDetails, PRICE_TTL_MS } from './ingest';
import { cards } from './schema';
import { chunk } from './variantSources';

export const DEFAULT_BATCH_SIZE = 12;
/** Stays under SQLite's bound-parameter limit. */
const READ_CHUNK_SIZE = 500;

export interface RefreshPricesOptions {
  fetchDetails?: (ids: string[]) => Promise<SettledDetails<DexCardDetail>>;
  batchSize?: number;
  isCancelled?: () => boolean;
  onProgress?: (done: number, total: number) => void;
  onBatchWritten?: () => void;
  now?: () => Date;
}

export interface PriceRefreshResult {
  status: 'done' | 'cancelled' | 'stopped';
  /** Stale ids after de-duplication. */
  total: number;
  fetched: number;
  failed: number;
}

/**
 * Ids out of `cardIds` whose stored prices are older than the TTL, de-duplicated. Ids missing
 * from SQLite are dropped: applyRestDetails would skip them anyway.
 */
export async function findStalePriceIds(
  db: Db,
  cardIds: readonly string[],
  now: Date = new Date(),
): Promise<string[]> {
  const uniqueIds = [...new Set(cardIds)];
  const checkedById = new Map<string, Date | null>();
  for (const ids of chunk(uniqueIds, READ_CHUNK_SIZE)) {
    const rows = await db
      .select({ id: cards.id, priceCheckedAt: cards.priceCheckedAt })
      .from(cards)
      .where(inArray(cards.id, ids));
    for (const row of rows) checkedById.set(row.id, row.priceCheckedAt);
  }
  const known = uniqueIds
    .filter((id) => checkedById.has(id))
    .map((id) => ({ id, priceCheckedAt: checkedById.get(id) ?? null }));
  return stalePriceIds(known, now, PRICE_TTL_MS);
}

/** Fetch one batch of REST card details and store their prices before returning. */
export async function refreshPriceBatch(
  db: Db,
  batch: string[],
  fetchDetails: (ids: string[]) => Promise<SettledDetails<DexCardDetail>> = fetchCardDetailsSettled,
): Promise<PriceBatchResult> {
  const { details, failedIds } = await fetchDetails(batch);
  await applyRestDetails(db, details);
  return { fetched: details.length, failed: failedIds.length };
}

/**
 * Price requests in flight anywhere in the app. Every price runner shares it, so a stats
 * screen re-opened while a batch is still loading waits for it instead of fetching it again.
 */
export const priceRequestsInFlight: InFlightPriceIds = new Map();

/**
 * Fetch REST prices for the cards whose prices are older than the TTL.
 * Each batch is written before the next starts, so a cancel or a dropped
 * connection keeps everything fetched so far. Template stats only (D19).
 */
export async function refreshCardPrices(
  db: Db,
  cardIds: readonly string[],
  opts: RefreshPricesOptions = {},
): Promise<PriceRefreshResult> {
  const fetchDetails = opts.fetchDetails ?? fetchCardDetailsSettled;
  const batchSize = opts.batchSize ?? DEFAULT_BATCH_SIZE;
  const now = (opts.now ?? (() => new Date()))();

  const staleIds = await findStalePriceIds(db, cardIds, now);

  const result: PriceRefreshResult = { status: 'done', total: staleIds.length, fetched: 0, failed: 0 };
  const failureStreak = createFailureStreak(FAILED_BATCH_STREAK);
  let lastBatchFailed = false;
  for (const batch of chunk(staleIds, batchSize)) {
    if (opts.isCancelled?.()) {
      result.status = 'cancelled';
      return result;
    }
    const batchResult = await refreshPriceBatch(db, batch, fetchDetails);
    result.fetched += batchResult.fetched;
    result.failed += batchResult.failed;
    opts.onBatchWritten?.();
    opts.onProgress?.(result.fetched + result.failed, result.total);
    lastBatchFailed = isFailedBatch(batchResult, batch.length);
    if (lastBatchFailed) failureStreak.fail();
    else failureStreak.succeed();
    if (failureStreak.tripped()) {
      result.status = 'stopped';
      return result;
    }
  }
  // A failed final batch means the connection is down even if the streak never tripped
  // (an offline single-batch run), so the caller must show the failure line.
  if (lastBatchFailed) result.status = 'stopped';
  return result;
}
