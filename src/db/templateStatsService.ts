import { inArray } from 'drizzle-orm';

import { computeTemplateStats, priceTargetIds, type StoredPrice, type TemplateStats } from '../lib/template/stats';
import { ownedLookupFrom } from '../lib/template/ownership';
import type { TemplateScope } from '../lib/template/scope';
import type { Db } from './client';
import { cardPrices, cards, collection, sets } from './schema';
import { getTemplateState, loadBinderCatalogue, syncPocketsTolerant } from './templateService';

export interface StatsCardInfo {
  name: string;
  number: string;
  setName: string;
  setId: string;
  /** '' when the set has no release date. */
  releaseDate: string;
  /** Lowest national Pokédex number printed on the card; null for trainers and energy. */
  dexNumber: number | null;
}

export interface TemplateStatsData {
  binderName: string;
  scopeType: TemplateScope['type'];
  stats: TemplateStats;
  cardInfo: Map<string, StatsCardInfo>;
  speciesNameByDex: Map<number, string>;
  priceTargets: string[];
}

// Chunked to stay under SQLite's bound-parameter limit.
const CHUNK_SIZE = 500;

export async function loadTemplateStats(db: Db, binderId: string): Promise<TemplateStatsData> {
  const catalogue = await loadBinderCatalogue(db, binderId);
  // Same reason as the restore plan: the stats screen can open before the binder itself did.
  await syncPocketsTolerant(db, binderId, catalogue);
  const state = await getTemplateState(db, binderId, catalogue);
  const owned = ownedLookupFrom(
    await db.select({ cardId: collection.cardId, variant: collection.variant }).from(collection),
  );

  const statsWithoutPrices = computeTemplateStats({
    pockets: state.pockets,
    outOfScope: state.outOfScope,
    shownCardId: state.shownCardId,
    owned,
    pricesByCard: new Map(),
    checkedAtByCard: new Map(),
  });
  // Prices are only needed for the cards the missing pockets point at.
  const cardIds = priceTargetIds(statsWithoutPrices);

  const pricesByCard = new Map<string, StoredPrice[]>();
  const checkedAtByCard = new Map<string, Date | null>();
  const cardInfo = new Map<string, StatsCardInfo>();
  for (let i = 0; i < cardIds.length; i += CHUNK_SIZE) {
    const chunk = cardIds.slice(i, i + CHUNK_SIZE);
    const priceRows = await db.select().from(cardPrices).where(inArray(cardPrices.cardId, chunk));
    for (const row of priceRows) {
      const list = pricesByCard.get(row.cardId) ?? [];
      list.push({ variant: row.variant, usd: row.marketUsd, fetchedAt: row.fetchedAt });
      pricesByCard.set(row.cardId, list);
    }
    // No join with sets: both tables have a `name` column, which the node:sqlite test shim
    // would collapse into one key. Set names come from a second small query instead.
    const cardRows = await db
      .select({
        id: cards.id,
        name: cards.name,
        number: cards.number,
        setId: cards.setId,
        dexIds: cards.nationalPokedexNumbers,
        priceCheckedAt: cards.priceCheckedAt,
      })
      .from(cards)
      .where(inArray(cards.id, chunk));
    const setIds = [...new Set(cardRows.map((row) => row.setId))];
    const setRows = await db
      .select({ id: sets.id, name: sets.name, releaseDate: sets.releaseDate })
      .from(sets)
      .where(inArray(sets.id, setIds));
    const setById = new Map(setRows.map((row) => [row.id, row]));
    for (const row of cardRows) {
      checkedAtByCard.set(row.id, row.priceCheckedAt);
      cardInfo.set(row.id, {
        name: row.name,
        number: row.number,
        setName: setById.get(row.setId)?.name ?? row.setId,
        setId: row.setId,
        releaseDate: setById.get(row.setId)?.releaseDate ?? '',
        dexNumber: row.dexIds.length > 0 ? Math.min(...row.dexIds) : null,
      });
    }
  }

  const stats = computeTemplateStats({
    pockets: state.pockets,
    outOfScope: state.outOfScope,
    shownCardId: state.shownCardId,
    owned,
    pricesByCard,
    checkedAtByCard,
  });
  return {
    binderName: state.binder.name,
    scopeType: state.scope.type,
    stats,
    cardInfo,
    speciesNameByDex: state.speciesNameByDex,
    priceTargets: priceTargetIds(stats),
  };
}
