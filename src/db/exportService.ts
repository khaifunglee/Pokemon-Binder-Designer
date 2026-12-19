import { asc, eq, inArray } from 'drizzle-orm';

import { stackedVariantsBySlot } from '../lib/binder/badges';
import { KNOWN_VARIANTS } from '../lib/tcgdex/mappers';
import type { ExportEntry } from '../lib/export/collectionCsv';
import type { Db } from './client';
import { binders, cards, collection, pages, sets, slots } from './schema';
import { loadOwnedVariantsByCard } from './stackingService';
import { getTemplateState } from './templateService';
import { chunk } from './variantSources';

// Well under SQLite's bound-variable limit for one IN list.
const READ_CHUNK_SIZE = 500;

interface Print {
  cardId: string;
  variant: string | null;
  quantity: number;
}

/**
 * Turns prints into export entries, merging repeats of one print (quantities add up).
 * A print whose card or set is not in the catalogue throws: an export never drops a row quietly.
 */
async function toEntries(db: Db, prints: readonly Print[]): Promise<ExportEntry[]> {
  const cardIds = [...new Set(prints.map((print) => print.cardId))];
  const cardById = new Map<string, typeof cards.$inferSelect>();
  for (const ids of chunk(cardIds, READ_CHUNK_SIZE)) {
    for (const card of await db.select().from(cards).where(inArray(cards.id, ids))) {
      cardById.set(card.id, card);
    }
  }
  const setIds = [...new Set([...cardById.values()].map((card) => card.setId))];
  const setById = new Map<string, { name: string; printedTotal: number }>();
  // Set names are read apart from cards: both tables have a `name` column.
  for (const ids of chunk(setIds, READ_CHUNK_SIZE)) {
    const rows = await db
      .select({ id: sets.id, name: sets.name, printedTotal: sets.printedTotal })
      .from(sets)
      .where(inArray(sets.id, ids));
    for (const row of rows) setById.set(row.id, row);
  }

  const merged = new Map<string, ExportEntry>();
  for (const print of prints) {
    const card = cardById.get(print.cardId);
    if (!card) throw new Error(`export: card ${print.cardId} (variant ${print.variant ?? 'default'}) is not in the catalogue`);
    const set = setById.get(card.setId);
    if (!set) throw new Error(`export: set ${card.setId} (card ${card.id}, variant ${print.variant ?? 'default'}) is not in the catalogue`);
    const variant = print.variant ?? card.variants[0] ?? 'normal';
    const key = `${card.id}::${variant}`;
    const existing = merged.get(key);
    if (existing) {
      existing.quantity += print.quantity;
      continue;
    }
    merged.set(key, {
      cardId: card.id,
      setName: set.name,
      printedTotal: set.printedTotal,
      cardName: card.name,
      number: card.number,
      rarity: card.rarity,
      variant,
      quantity: print.quantity,
    });
  }
  return [...merged.values()];
}

async function loadBaseVariants(db: Db, cardIds: string[]): Promise<Map<string, string>> {
  const base = new Map<string, string>();
  for (const ids of chunk(cardIds, READ_CHUNK_SIZE)) {
    const rows = await db.select({ id: cards.id, variants: cards.variants }).from(cards).where(inArray(cards.id, ids));
    for (const row of rows) if (row.variants[0] !== undefined) base.set(row.id, row.variants[0]);
  }
  return base;
}

/** The whole collection: one entry per collection row, 2 copies when it has spares. */
export async function exportCollectionEntries(db: Db): Promise<ExportEntry[]> {
  const rows = await db
    .select()
    .from(collection)
    .orderBy(asc(collection.cardId), asc(collection.variant));
  return toEntries(
    db,
    rows.map((row) => ({ cardId: row.cardId, variant: row.variant, quantity: row.hasSpares ? 2 : 1 })),
  );
}

/**
 * One binder. A collection binder exports each placed card + variant, with the number of pockets
 * holding it as the quantity. A template binder exports its owned pockets, one copy each.
 */
export async function exportBinderEntries(db: Db, binderId: string): Promise<ExportEntry[]> {
  const [binderRow] = await db
    .select({ kind: binders.kind, variantStacking: binders.variantStacking })
    .from(binders).where(eq(binders.id, binderId));
  if (!binderRow) throw new Error(`export: binder ${binderId} not found`);
  if (binderRow.kind === 'template') return exportTemplateEntries(db, binderId);

  const pockets = await db
    .select({ slotId: slots.id, cardId: slots.cardId, variant: slots.variant })
    .from(slots)
    .innerJoin(pages, eq(slots.pageId, pages.id))
    .where(eq(pages.binderId, binderId))
    .orderBy(asc(pages.pageIndex), asc(slots.slotIndex));
  // With stacking on, the owned variants of a placed card sit in its stack pocket as badges
  // without slot rows of their own; they are part of what the binder holds, so they are exported
  // too. This follows variantStacking only, not the show-variant-badges display setting: the CSV
  // records what the binder holds, not what is displayed. Same rule as the pocket badges: only the stack pocket, skipping variants with a pocket.
  const ownedByCard = binderRow.variantStacking ? loadOwnedVariantsByCard(db, binderId) : new Map<string, string[]>();
  const stackedBySlot = stackedVariantsBySlot(pockets, ownedByCard);
  const baseVariantByCard = await loadBaseVariants(db, [...ownedByCard.keys()]);
  const prints: Print[] = [];
  for (const pocket of pockets) {
    if (pocket.cardId === null) continue;
    prints.push({ cardId: pocket.cardId, variant: pocket.variant, quantity: 1 });
    // An unset placed variant means the card's base print (see toEntries).
    const placed = pocket.variant ?? baseVariantByCard.get(pocket.cardId) ?? 'normal';
    for (const stacked of stackedBySlot.get(pocket.slotId) ?? []) {
      if (stacked !== placed) prints.push({ cardId: pocket.cardId, variant: stacked, quantity: 1 });
    }
  }
  return toEntries(db, prints);
}

/** The owned variant that comes first in the app's canonical order (unknown ones last, alphabetical). */
function firstOwnedVariant(owned: ReadonlySet<string>): string {
  const rank = (variant: string): number => {
    const index = (KNOWN_VARIANTS as readonly string[]).indexOf(variant);
    return index === -1 ? KNOWN_VARIANTS.length : index;
  };
  return [...owned].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))[0];
}

async function exportTemplateEntries(db: Db, binderId: string): Promise<ExportEntry[]> {
  const state = await getTemplateState(db, binderId);
  const ownedRows = await db.select().from(collection);
  const ownedVariants = new Map<string, Set<string>>();
  for (const row of ownedRows) {
    const variants = ownedVariants.get(row.cardId) ?? new Set<string>();
    variants.add(row.variant);
    ownedVariants.set(row.cardId, variants);
  }

  const prints: Print[] = [];
  for (const pocket of state.pockets) {
    if (pocket.key.kind === 'none' || state.outOfScope.has(pocket.slotId)) continue;
    const cardId = pocket.key.kind === 'card' ? pocket.key.cardId : (state.shownCardId.get(pocket.slotId) ?? null);
    if (cardId === null) continue;
    const owned = ownedVariants.get(cardId);
    if (!owned || owned.size === 0) continue;
    // A pocket keyed to one variant exports that variant; otherwise the first variant owned.
    const wanted = pocket.key.kind === 'card' ? pocket.key.variant : null;
    if (wanted !== null) {
      if (owned.has(wanted)) prints.push({ cardId, variant: wanted, quantity: 1 });
      continue;
    }
    const firstOwned = firstOwnedVariant(owned);
    prints.push({ cardId, variant: firstOwned, quantity: 1 });
  }
  return toEntries(db, prints);
}
