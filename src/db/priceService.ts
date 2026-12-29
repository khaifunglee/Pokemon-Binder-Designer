import { inArray } from 'drizzle-orm';

import { stalePriceIds } from '../lib/prices/freshness';
import type { InFlightPriceIds, PriceBatchResult } from '../lib/prices/refreshRunner';
import { fetchCardDetailsSettled, type SettledDetails } from '../lib/tcgdex/api';
import type { DexCardDetail } from '../lib/tcgdex/types';
import type { Db } from './client';
import { applyRestDetails, PRICE_TTL_MS } from './ingest';
import { cards } from './schema';
import { chunk } from './variantSources';

export const DEFAULT_BATCH_SIZE = 12;
/** Stays under SQLite's bound-parameter limit. */
const READ_CHUNK_SIZE = 500;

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
  fetchDetails: (
    ids: string[],
  ) => Promise<Pick<SettledDetails<DexCardDetail>, 'details' | 'failedIds'>> = fetchCardDetailsSettled,
): Promise<PriceBatchResult> {
  const { details, failedIds } = await fetchDetails(batch);
  await applyRestDetails(db, details);
  return { fetched: details.length, failed: failedIds.length };
}

/**
 * Price requests in flight anywhere in the app (template stats and the collection
 * owned list). Every price runner shares it, so a stats screen re-opened while a
 * batch is still loading waits for it instead of fetching it again.
 */
export const priceRequestsInFlight: InFlightPriceIds = new Map();
