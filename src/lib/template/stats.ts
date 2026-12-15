import { completionPercent } from '../binder/completion';
import type { OwnedLookup, TemplatePocket } from './ownership';
import type { PocketKey } from './pockets';

export interface StoredPrice {
  variant: string;
  usd: number;
  fetchedAt: Date;
}

export interface TemplateStatsInput {
  pockets: readonly TemplatePocket[];
  /** Slot ids. */
  outOfScope: ReadonlySet<string>;
  shownCardId: ReadonlyMap<string, string | null>;
  owned: OwnedLookup;
  pricesByCard: ReadonlyMap<string, readonly StoredPrice[]>;
  /** cards.price_checked_at */
  checkedAtByCard: ReadonlyMap<string, Date | null>;
}

export type UnpricedReason = 'noChase' | 'notLoaded' | 'noPrice';

export interface MissingPocket {
  slotId: string;
  ordinal: number;
  key: PocketKey;
  /** Card whose price applies (the pocket's card, or the chase card). */
  priceCardId: string | null;
  /** Variant priced (the cheapest one for null-variant pockets). */
  priceVariant: string | null;
  priceUsd: number | null;
  /** Null when priced. */
  unpricedReason: UnpricedReason | null;
}

export interface TemplateStats {
  countedPockets: number;
  ownedPockets: number;
  percent: number;
  /** Binder order. */
  missing: MissingPocket[];
  costUsd: number;
  pricedMissing: number;
  /** Oldest fetchedAt among exactly the prices summed into costUsd. */
  oldestPriceAt: Date | null;
}

function pickPrice(prices: readonly StoredPrice[], variant: string | null): StoredPrice | null {
  if (variant !== null) return prices.find((p) => p.variant === variant) ?? null;
  let cheapest: StoredPrice | null = null;
  // Strict `<` keeps the first stored variant on ties, so the pick is deterministic.
  for (const candidate of prices) {
    if (cheapest === null || candidate.usd < cheapest.usd) cheapest = candidate;
  }
  return cheapest;
}

function missingPocket(pocket: TemplatePocket, input: TemplateStatsInput): MissingPocket {
  const { key, slotId, ordinal } = pocket;
  const base = { slotId, ordinal, key };

  let priceCardId: string | null = null;
  let wantedVariant: string | null = null;
  if (key.kind === 'card') {
    priceCardId = key.cardId;
    wantedVariant = key.variant;
  } else {
    priceCardId = pocket.chaseCardId;
  }

  if (priceCardId === null) {
    return { ...base, priceCardId: null, priceVariant: null, priceUsd: null, unpricedReason: 'noChase' };
  }

  const price = pickPrice(input.pricesByCard.get(priceCardId) ?? [], wantedVariant);
  if (price !== null) {
    return {
      ...base,
      priceCardId,
      priceVariant: price.variant,
      priceUsd: price.usd,
      unpricedReason: null,
    };
  }
  const neverChecked = input.checkedAtByCard.get(priceCardId) == null;
  return {
    ...base,
    priceCardId,
    priceVariant: wantedVariant,
    priceUsd: null,
    unpricedReason: neverChecked ? 'notLoaded' : 'noPrice',
  };
}

export function computeTemplateStats(input: TemplateStatsInput): TemplateStats {
  let countedPockets = 0;
  let ownedPockets = 0;
  const missing: MissingPocket[] = [];
  let costUsd = 0;
  let pricedMissing = 0;
  let oldestPriceAt: Date | null = null;

  for (const pocket of input.pockets) {
    const { key } = pocket;
    if (key.kind === 'none' || input.outOfScope.has(pocket.slotId)) continue;
    countedPockets++;

    const isOwned =
      key.kind === 'card'
        ? input.owned.owns(key.cardId, key.variant)
        : (input.shownCardId.get(pocket.slotId) ?? null) !== null;
    if (isOwned) {
      ownedPockets++;
      continue;
    }

    const entry = missingPocket(pocket, input);
    missing.push(entry);
    if (entry.priceUsd === null || entry.priceCardId === null) continue;

    costUsd += entry.priceUsd;
    pricedMissing++;
    const used = input.pricesByCard
      .get(entry.priceCardId)
      ?.find((p) => p.variant === entry.priceVariant);
    if (used && (oldestPriceAt === null || used.fetchedAt < oldestPriceAt)) {
      oldestPriceAt = used.fetchedAt;
    }
  }

  return {
    countedPockets,
    ownedPockets,
    percent: completionPercent(ownedPockets, countedPockets),
    missing,
    costUsd,
    pricedMissing,
    oldestPriceAt,
  };
}

export function priceTargetIds(stats: TemplateStats): string[] {
  const ids = new Set<string>();
  for (const entry of stats.missing) {
    if (entry.priceCardId !== null) ids.add(entry.priceCardId);
  }
  return [...ids];
}
