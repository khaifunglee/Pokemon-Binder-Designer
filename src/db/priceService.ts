import { inArray } from 'drizzle-orm';

import { stalePriceIds } from '../lib/prices/freshness';
import { fetchCardDetailsSettled, type SettledDetails } from '../lib/tcgdex/api';
import type { DexCardDetail } from '../lib/tcgdex/types';
import { createFailureStreak } from '../lib/throttle';
import type { Db } from './client';
import { applyRestDetails, PRICE_TTL_MS } from './ingest';
import { cards } from './schema';
import { chunk } from './variantSources';

const DEFAULT_BATCH_SIZE = 12;
/** A batch with at least this share of failed ids counts as failed (partial outages still trip the stop). */
const FAILED_BATCH_RATIO = 0.5;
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

  const uniqueIds = [...new Set(cardIds)];
  const checkedById = new Map<string, Date | null>();
  for (const ids of chunk(uniqueIds, READ_CHUNK_SIZE)) {
    const rows = await db
      .select({ id: cards.id, priceCheckedAt: cards.priceCheckedAt })
      .from(cards)
      .where(inArray(cards.id, ids));
    for (const row of rows) checkedById.set(row.id, row.priceCheckedAt);
  }
  // Ids missing from SQLite are dropped: applyRestDetails would skip them anyway.
  const known = uniqueIds
    .filter((id) => checkedById.has(id))
    .map((id) => ({ id, priceCheckedAt: checkedById.get(id) ?? null }));
  const staleIds = stalePriceIds(known, now, PRICE_TTL_MS);

  const result: PriceRefreshResult = { status: 'done', total: staleIds.length, fetched: 0, failed: 0 };
  const failureStreak = createFailureStreak(2);
  let lastBatchFailed = false;
  for (const batch of chunk(staleIds, batchSize)) {
    if (opts.isCancelled?.()) {
      result.status = 'cancelled';
      return result;
    }
    const { details, failedIds } = await fetchDetails(batch);
    await applyRestDetails(db, details);
    result.fetched += details.length;
    result.failed += failedIds.length;
    opts.onBatchWritten?.();
    opts.onProgress?.(result.fetched + result.failed, result.total);
    lastBatchFailed = failedIds.length / batch.length >= FAILED_BATCH_RATIO;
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
