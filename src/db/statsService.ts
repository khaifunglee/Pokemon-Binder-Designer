import { asc, eq, inArray, max, sql } from 'drizzle-orm';

import { computeCompletion, entryKey } from '../lib/binder/completion';
import type { CompletionSummary, SetCompletionInput } from '../lib/binder/completion';
import type { OwnedRow } from '../lib/binder/ownedList';
import type { Db } from './client';
import { binders, cardPrices, cards, collection, pages, sets, slots } from './schema';

export interface CardMeta {
  name: string;
  number: string;
}

export interface OwnedEntry {
  cardId: string;
  variant: string;
  owned: boolean;
}

export interface BinderStats {
  summary: CompletionSummary;
  /** setId → display name, for the per-set sections. */
  setNames: Map<string, string>;
  /** cardId → name/number, for rendering entries. */
  cardMeta: Map<string, CardMeta>;
  /** Full checklist per set, collector order, with ownership flags. */
  entriesBySet: Map<string, OwnedEntry[]>;
  /** (cardId::variant) → USD market price. */
  pricesUsd: Map<string, number>;
  /** Newest price row among the binder's sets; null = no price data. */
  pricesFetchedAt: Date | null;
  /** Template binders get their own stats in step 6; until then they report no sets. */
  isTemplate: boolean;
}

function emptyStats(isTemplate: boolean): BinderStats {
  return {
    summary: { sets: [], total: 0, ownedCount: 0, costUsd: 0, unpricedCount: 0 },
    setNames: new Map(),
    cardMeta: new Map(),
    entriesBySet: new Map(),
    pricesUsd: new Map(),
    pricesFetchedAt: null,
    isTemplate,
  };
}

/**
 * Completion of a binder vs the full variant-level checklists of every
 * set it contains, plus USD cost-to-complete. Reads SQLite only.
 */
export async function computeBinderStats(
  db: Db,
  binderId: string,
): Promise<BinderStats> {
  const [binder] = await db.select({ kind: binders.kind }).from(binders).where(eq(binders.id, binderId));
  // No sets means StatsScreen's price refresh loop has nothing to fetch: an artist template
  // touches ~100 sets, and whole-set completion is the wrong measure for it anyway.
  if (binder?.kind === 'template') return emptyStats(true);

  const setIdRows = await db
    .selectDistinct({ setId: cards.setId })
    .from(slots)
    .innerJoin(pages, eq(slots.pageId, pages.id))
    .innerJoin(cards, eq(slots.cardId, cards.id))
    .where(eq(pages.binderId, binderId));
  const setIds = setIdRows.map((r) => r.setId);

  if (setIds.length === 0) return emptyStats(false);

  const [setRows, cardRows, ownedRows, priceRows, [priceAge]] = await Promise.all([
    db
      .select({ id: sets.id, name: sets.name, releaseDate: sets.releaseDate })
      .from(sets)
      .where(inArray(sets.id, setIds)),
    db
      .select({
        id: cards.id,
        setId: cards.setId,
        name: cards.name,
        number: cards.number,
        variants: cards.variants,
      })
      .from(cards)
      .where(inArray(cards.setId, setIds))
      .orderBy(asc(sql`CAST(${cards.number} AS INTEGER)`), asc(cards.number)),
    db
      .select({ cardId: collection.cardId, variant: collection.variant })
      .from(collection),
    db
      .select({
        cardId: cardPrices.cardId,
        variant: cardPrices.variant,
        marketUsd: cardPrices.marketUsd,
      })
      .from(cardPrices)
      .innerJoin(cards, eq(cardPrices.cardId, cards.id))
      .where(inArray(cards.setId, setIds)),
    db
      .select({ newest: max(cardPrices.fetchedAt) })
      .from(cardPrices)
      .innerJoin(cards, eq(cardPrices.cardId, cards.id))
      .where(inArray(cards.setId, setIds)),
  ]);

  const releaseOrder = new Map(setRows.map((s) => [s.id, s.releaseDate]));
  const inputs = new Map<string, SetCompletionInput>(
    setIds.map((id) => [id, { setId: id, entries: [] }]),
  );
  const cardMeta = new Map<string, CardMeta>();
  for (const card of cardRows) {
    cardMeta.set(card.id, { name: card.name, number: card.number });
    const input = inputs.get(card.setId);
    if (!input) continue;
    for (const variant of card.variants.length > 0 ? card.variants : ['normal']) {
      input.entries.push({ cardId: card.id, variant });
    }
  }

  const ownedKeys = new Set(ownedRows.map((r) => entryKey(r)));
  const pricesUsd = new Map(priceRows.map((r) => [entryKey(r), r.marketUsd]));

  const orderedInputs = [...inputs.values()].sort((a, b) =>
    (releaseOrder.get(a.setId) ?? '') < (releaseOrder.get(b.setId) ?? '') ? -1 : 1,
  );

  const entriesBySet = new Map(
    orderedInputs.map((input) => [
      input.setId,
      input.entries.map((e) => ({ ...e, owned: ownedKeys.has(entryKey(e)) })),
    ]),
  );

  return {
    summary: computeCompletion(orderedInputs, ownedKeys, pricesUsd),
    setNames: new Map(setRows.map((s) => [s.id, s.name])),
    cardMeta,
    entriesBySet,
    pricesUsd,
    pricesFetchedAt: priceAge?.newest ?? null,
    isTemplate: false,
  };
}

/**
 * One row per filled pocket of a collection binder (stacked badge-only variants are not
 * pockets). Reads SQLite only: collection binders make no price requests.
 */
export async function loadOwnedList(db: Db, binderId: string): Promise<OwnedRow[]> {
  const pocketRows = await db
    .select({
      // Aliased: slots.id and cards.id are both `id`, which the node:sqlite test shim collapses.
      slotId: sql<string>`${slots.id}`.as('slot_id'),
      cardId: sql<string>`${cards.id}`.as('card_id'),
      variant: slots.variant,
      name: cards.name,
      number: cards.number,
      setId: cards.setId,
    })
    .from(slots)
    .innerJoin(pages, eq(slots.pageId, pages.id))
    .innerJoin(cards, eq(slots.cardId, cards.id))
    .where(eq(pages.binderId, binderId));
  if (pocketRows.length === 0) return [];

  // Set names are read separately: the node:sqlite test shim collapses duplicate `name` columns in a join.
  const setIds = [...new Set(pocketRows.map((r) => r.setId))];
  const setRows = await db
    .select({ id: sets.id, name: sets.name, releaseDate: sets.releaseDate })
    .from(sets)
    .where(inArray(sets.id, setIds));
  const setById = new Map(setRows.map((s) => [s.id, s]));

  return pocketRows.map((r) => ({
    slotId: r.slotId,
    cardId: r.cardId,
    variant: r.variant ?? 'normal',
    name: r.name,
    number: r.number,
    setId: r.setId,
    setName: setById.get(r.setId)?.name ?? r.setId,
    releaseDate: setById.get(r.setId)?.releaseDate ?? '',
  }));
}
