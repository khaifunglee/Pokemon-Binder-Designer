import type { StackSlot } from '../binder/stacking';
import { SET_ALIASES, cleanSetName } from './setAliases';
import type { ImportRow } from './types';

/**
 * Pure matching for CSV import: set references and cards resolve against
 * data the caller loads from SQLite; no I/O here.
 */

export interface SetRef {
  id: string;
  name: string;
  ptcgoCode: string | null;
}

export interface CardRef {
  id: string;
  name: string;
  number: string;
  variants: string[];
}

/** Compare form for collector numbers: uppercase, leading zeros dropped. */
export function numberKey(raw: string): string {
  const upper = raw.trim().toUpperCase();
  const stripped = upper.replace(/^0+(?=.)/, '');
  return stripped;
}

/**
 * Resolve which set a row refers to. Each value (set code first, then set
 * name) is tried as: exact id/name, a ptcgo code held by exactly one set, the
 * cleaned name, then the alias list; sources disagree about what goes in their
 * "Set" column.
 *
 * A ptcgo code shared by several sets (30C is both 30th and 30th-c) is
 * ignored: picking one would silently import cards into the wrong set, while
 * falling through lets the name decide or the row be skipped.
 */
export function resolveSetRef(
  row: Pick<ImportRow, 'setCode' | 'setName'>,
  sets: SetRef[],
): SetRef | null {
  const ci = (s: string) => s.trim().toLowerCase();
  for (const value of [row.setCode, row.setName]) {
    if (!value) continue;
    const needle = ci(value);

    const exact = sets.find((s) => ci(s.id) === needle || ci(s.name) === needle);
    if (exact) return exact;

    const codeMatches = sets.filter((s) => s.ptcgoCode !== null && ci(s.ptcgoCode) === needle);
    if (codeMatches.length === 1) return codeMatches[0];

    const cleaned = cleanSetName(value);
    if (cleaned === '') continue;
    const byCleanedName = sets.find((s) => cleanSetName(s.name) === cleaned);
    if (byCleanedName) return byCleanedName;

    const aliasTarget = SET_ALIASES.get(cleaned);
    if (aliasTarget !== undefined) {
      const aliased = sets.find((s) => s.id === aliasTarget);
      if (aliased) return aliased;
    }
  }
  return null;
}

export type CardMatch =
  | { status: 'matched'; card: CardRef; variant: string }
  | { status: 'no-card' }
  | { status: 'ambiguous' };

/**
 * Match a row inside a set's card list: collector number first (name as
 * tie-breaker for shared numbers), else unique name match. The variant is
 * the row's hint when the card actually has it, else the card's default.
 */
export function matchCardInSet(
  row: Pick<ImportRow, 'name' | 'number' | 'variantHint'>,
  cards: CardRef[],
): CardMatch {
  const ciName = row.name?.trim().toLowerCase() ?? null;

  let candidates: CardRef[] = [];
  if (row.number !== null) {
    const key = numberKey(row.number);
    candidates = cards.filter((c) => numberKey(c.number) === key);
    if (candidates.length > 1 && ciName) {
      const byName = candidates.filter((c) => c.name.trim().toLowerCase() === ciName);
      if (byName.length > 0) candidates = byName;
    }
  } else if (ciName) {
    candidates = cards.filter((c) => c.name.trim().toLowerCase() === ciName);
  }

  if (candidates.length === 0) return { status: 'no-card' };
  if (candidates.length > 1) return { status: 'ambiguous' };

  const card = candidates[0];
  const variant =
    row.variantHint !== null && card.variants.includes(row.variantHint)
      ? row.variantHint
      : (card.variants[0] ?? 'normal');
  return { status: 'matched', card, variant };
}

export interface ImportPlan {
  /** Prints that need a new pocket (never ones the binder already holds). */
  placements: { cardId: string; variant: string }[];
  /** Every distinct print in the file; spares when the file lists more than one copy. */
  owned: { cardId: string; variant: string; spares: boolean }[];
  sparesCount: number;
}

/**
 * Plan an import. Owned counts are not tracked, only "owned" and "has spares",
 * so a quantity just decides the spares flag; there is no cap to hit. Pockets
 * hold one print each, so a print already in the binder is never placed again
 * (re-importing the same file is a no-op for pockets). With stacking, variants
 * of one card share a pocket, so only the first row's variant gets one.
 */
export function planImport(
  matched: readonly { cardId: string; variant: string; quantity: number }[],
  stacking: boolean,
  binderPockets: readonly StackSlot[],
): ImportPlan {
  const quantityByPrint = new Map<string, { cardId: string; variant: string; quantity: number }>();
  for (const m of matched) {
    const key = `${m.cardId}::${m.variant}`;
    const existing = quantityByPrint.get(key);
    if (existing) existing.quantity += m.quantity;
    else quantityByPrint.set(key, { ...m });
  }
  const owned = [...quantityByPrint.values()].map((p) => ({
    cardId: p.cardId,
    variant: p.variant,
    spares: p.quantity > 1,
  }));

  const placedPrints = new Set<string>();
  const placedCards = new Set<string>();
  for (const pocket of binderPockets) {
    if (pocket.cardId === null) continue;
    placedCards.add(pocket.cardId);
    // A pocket with an unknown variant says nothing about which print it holds.
    if (pocket.variant !== null) placedPrints.add(`${pocket.cardId}::${pocket.variant}`);
  }

  const placements: ImportPlan['placements'] = [];
  for (const m of matched) {
    const key = stacking ? m.cardId : `${m.cardId}::${m.variant}`;
    const taken = stacking ? placedCards : placedPrints;
    if (taken.has(key)) continue;
    taken.add(key);
    placements.push({ cardId: m.cardId, variant: m.variant });
  }
  return { placements, owned, sparesCount: owned.filter((o) => o.spares).length };
}
