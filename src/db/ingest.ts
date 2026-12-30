import { eq, inArray, sql } from 'drizzle-orm';

import { logCatalogue, warnCatalogue } from '../lib/catalogueLog';
import {
  fetchSetBriefs,
  fetchSetDetailsSettled,
  fetchSeriesSetIds,
} from '../lib/tcgdex/api';
import { isKnownNonPocketSet, POCKET_SERIES_ID, selectSetsToFetch } from '../lib/tcgdex/filter';
import { deriveVariants, extractPrices, mapSetDetail } from '../lib/tcgdex/mappers';
import { isValidSetDetail } from '../lib/tcgdex/setGuard';
import type { DexCardDetail } from '../lib/tcgdex/types';
import { mergeVariants, priceVariants } from '../lib/tcgdex/variants';
import type { Db } from './client';
import { cardPrices, cards, sets } from './schema';
import type { SetInsert } from './schema';
import { chunk, loadVariantSources } from './variantSources';

export async function upsertSets(db: Db, rows: SetInsert[]): Promise<void> {
  if (rows.length === 0) return;
  // Sync callback + .run(): see loadVariantSources on drizzle's expo-sqlite transactions.
  db.transaction((tx) => {
    for (const batch of chunk(rows)) {
      tx
        .insert(sets)
        .values(batch)
        .onConflictDoUpdate({
          target: sets.id,
          // cardsIngestedAt and the variant bookkeeping are preserved.
          set: {
            name: sql`excluded.name`,
            series: sql`excluded.series`,
            printedTotal: sql`excluded.printed_total`,
            total: sql`excluded.total`,
            releaseDate: sql`excluded.release_date`,
            ptcgoCode: sql`excluded.ptcgo_code`,
            symbolUri: sql`excluded.symbol_uri`,
            logoUri: sql`excluded.logo_uri`,
          },
        })
        .run();
    }
  });
}

/**
 * Refresh the sets catalog: cheap brief listing, then full details only
 * for sets we don't have yet (details carry release dates and the
 * TCGplayer set code GraphQL lacks). Card data comes from
 * catalogueSync.ts, only for sets this function let in.
 *
 * TCG Pocket (digital-only) sets are excluded and never fetched. Their
 * ids come from one small series lookup on every sync (no cache), run
 * alongside the set list. If either fails, the whole sync stops before
 * anything is stored, rather than ingesting unfiltered.
 */
export async function ingestSets(db: Db): Promise<number> {
  const [pocketSetIds, briefs] = await Promise.all([
    fetchSeriesSetIds(POCKET_SERIES_ID),
    fetchSetBriefs(),
  ]);
  const pocketIds = new Set(pocketSetIds);
  const known = new Set(
    (await db.select({ id: sets.id }).from(sets)).map((r) => r.id),
  );
  const missing = selectSetsToFetch(briefs, known, pocketIds);
  if (missing.length === 0) return 0;
  return (await refreshSetRows(db, missing)).stored;
}

/**
 * Fetch REST set details and upsert the ones that arrive, are well formed and
 * name a non-Pocket series. A failed or malformed set is logged by id, left out
 * of `stored` and retried next sync, instead of failing the whole listing (and
 * trapping onboarding). `missing` counts the sets TCGdex no longer has (404).
 */
export async function refreshSetRows(
  db: Db,
  setIds: string[],
): Promise<{ stored: number; missing: number }> {
  const { details, failedIds, missingIds } = await fetchSetDetailsSettled(setIds);
  // Details arrive in request order with the failures left out.
  const answeredIds = setIds.filter((id) => !failedIds.includes(id));
  const malformedIds = answeredIds.filter((id, i) => !isValidSetDetail(details[i], id));
  const badIds = [...failedIds, ...malformedIds];
  if (badIds.length > 0) warnCatalogue(`set details failed for ${badIds.join(', ')}`);
  const kept = details
    .filter((detail, i) => isValidSetDetail(detail, answeredIds[i]))
    .filter(isKnownNonPocketSet);
  await upsertSets(db, kept.map(mapSetDetail));
  return { stored: kept.length, missing: missingIds.length };
}

/** The answer is untrusted, so the block can be missing or of another type. */
const hasVariantFlags = (detail: DexCardDetail): boolean =>
  detail.variants != null && typeof detail.variants === 'object' && !Array.isArray(detail.variants);

/**
 * Write what REST card details say about variants (TCGplayer price keys)
 * and their prices. A card's price rows are replaced wholesale, so a
 * variant TCGplayer no longer lists loses its row; an answer that lists no
 * TCGplayer variant at all keeps the rows and their age, and only stamps the
 * card checked so it is asked again after the TTL. An answer without variant
 * flags keeps the stored flags. Never touches card
 * metadata or the set's sync marker, so it can't regress GraphQL data.
 * Cards not in SQLite are skipped.
 */
export async function applyRestDetails(
  db: Db,
  details: DexCardDetail[],
): Promise<void> {
  if (details.length === 0) return;
  // The last response for a card wins, so replace-on-write holds when an id repeats in one batch.
  const lastById = new Map<string, DexCardDetail>();
  for (const detail of details) lastById.set(detail.id, detail);
  const uniqueDetails = [...lastById.values()];
  const now = new Date();
  const unknownKeys = new Set<string>();
  db.transaction((tx) => {
    const stored = loadVariantSources(
      tx,
      uniqueDetails.map((d) => d.id),
    );
    const known = uniqueDetails.filter((d) => stored.has(d.id));
    const listedById = new Map(
      known.map((d) => [d.id, priceVariants(d.pricing?.tcgplayer, (key) => unknownKeys.add(key))]),
    );
    // No price data at all is a gap in the answer, not a price change: what is stored stays.
    const hasPriceData = (d: DexCardDetail) => listedById.get(d.id)!.length > 0;
    for (const detail of known) {
      const sources = stored.get(detail.id)!;
      // Same for the flags: deriving them from a missing block would claim the card is normal only.
      const flags =
        hasVariantFlags(detail) || sources.flags.length === 0 ? deriveVariants(detail) : sources.flags;
      const prices = hasPriceData(detail) ? listedById.get(detail.id)! : (sources.prices ?? []);
      tx.update(cards)
        .set({
          flagVariants: flags,
          priceVariants: prices,
          priceCheckedAt: now,
          variants: mergeVariants({
            flags,
            prices,
            manual: sources.manual,
            inUse: sources.inUse,
          }),
        })
        .where(eq(cards.id, detail.id))
        .run();
    }
    const replacedIds = known.filter(hasPriceData).map((d) => d.id);
    for (const ids of chunk(replacedIds)) {
      tx.delete(cardPrices).where(inArray(cardPrices.cardId, ids)).run();
    }
    // Several TCGdex keys alias one variant (holo/holofoil, ...). Keep the last
    // entry per (card, variant), as the old upsert did, so the PK can't collide.
    const priceRowsByKey = new Map<string, { cardId: string; variant: string; marketUsd: number; fetchedAt: Date }>();
    for (const c of known) {
      for (const p of extractPrices(c)) {
        priceRowsByKey.set(`${c.id}\u0000${p.variant}`, { cardId: c.id, ...p, fetchedAt: now });
      }
    }
    for (const batch of chunk([...priceRowsByKey.values()])) {
      tx.insert(cardPrices).values(batch).run();
    }
  });
  if (unknownKeys.size > 0) {
    logCatalogue(`unknown price keys: ${[...unknownKeys].sort().join(', ')}`);
  }
}

export const PRICE_TTL_MS = 24 * 60 * 60 * 1000;
