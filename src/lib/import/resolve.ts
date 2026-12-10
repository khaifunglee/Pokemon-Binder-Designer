import type { StackSlot } from '../binder/stacking';
import { ORIGINAL_NUMBER_REPRINT_SETS, SET_ALIASES, cleanSetName } from './setAliases';
import type { ImportProblem, ImportResolution, ImportRow, MatchedImportRow } from './types';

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

/** Where a row's set reference led. */
export type SetResolution =
  | { status: 'resolved'; set: SetRef }
  | { status: 'unrecognized' }
  /** The set code and the set name each name a different set. */
  | { status: 'conflict' };

/**
 * Resolve one set code or set name: exact id/name, a ptcgo code held by
 * exactly one set, the cleaned name, then the alias list; sources disagree
 * about what goes in their "Set" column.
 *
 * A ptcgo code shared by several sets (30C is both 30th and 30th-c) is
 * ignored: picking one would silently import cards into the wrong set, while
 * falling through lets the cleaned name decide. A value that is one set's id
 * and another set's ptcgo code ("G1": Generations' id, Gym Heroes' code) is
 * ambiguous the same way, so it resolves to nothing.
 */
function resolveSetValue(value: string, sets: SetRef[]): SetRef | null {
  const ci = (s: string) => s.trim().toLowerCase();
  const needle = ci(value);

  const exact = sets.find((s) => ci(s.id) === needle || ci(s.name) === needle);
  const codeMatches = sets.filter((s) => s.ptcgoCode !== null && ci(s.ptcgoCode) === needle);
  if (exact) return codeMatches.some((s) => s.id !== exact.id) ? null : exact;
  if (codeMatches.length === 1) return codeMatches[0];

  const cleaned = cleanSetName(value);
  if (cleaned === '') return null;
  const byCleanedName = sets.find((s) => cleanSetName(s.name) === cleaned);
  if (byCleanedName) return byCleanedName;

  const aliasTarget = SET_ALIASES.get(cleaned);
  if (aliasTarget === undefined) return null;
  return sets.find((s) => s.id === aliasTarget) ?? null;
}

/**
 * Resolve which set a row refers to. The set code and the set name are
 * resolved independently: when both name a set and they differ, the row is a
 * conflict rather than a guess, because either one could be the wrong set.
 */
export function resolveSetRef(
  row: Pick<ImportRow, 'setCode' | 'setName'>,
  sets: SetRef[],
): SetResolution {
  const byCode = row.setCode ? resolveSetValue(row.setCode, sets) : null;
  const byName = row.setName ? resolveSetValue(row.setName, sets) : null;
  if (byCode && byName && byCode.id !== byName.id) return { status: 'conflict' };
  const set = byCode ?? byName;
  return set ? { status: 'resolved', set } : { status: 'unrecognized' };
}

/** The file's own variant text, kept so the preview can say what was not found. */
export interface VariantWarning {
  requested: string;
}

export type CardMatch =
  | { status: 'matched'; card: CardRef; variant: string; variantWarning: VariantWarning | null }
  | { status: 'no-card' }
  | { status: 'ambiguous' };

/**
 * Compare form for card names: lowercase, brackets as parentheses, "-GX" style
 * hyphens as spaces, male/female signs as " m" / " f", spaces collapsed.
 * The signs are swapped as bare literals and the space before them is left to
 * the collapse: a "\s*♂" pattern retries every start of a long whitespace run,
 * which Hermes does in quadratic time (40k spaces took seconds).
 */
export function normalizeCardName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\[/g, '(')
    .replace(/\]/g, ')')
    .replace(/-(gx|ex|v|vmax|vstar)\b/g, ' $1')
    .replace(/♂/g, ' m')
    .replace(/♀/g, ' f')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Pick the variant a row is imported as. The import never adds a variant to a
 * card, so a missing one falls back to the card's first variant, with a warning
 * when the file did name something.
 */
export function chooseVariant(
  hint: string | null,
  variantRaw: string | null,
  available: readonly string[],
): { variant: string; warning: VariantWarning | null } {
  if (hint !== null && available.includes(hint)) return { variant: hint, warning: null };

  // TCGplayer's "1st Edition" means the first print of this card, whatever its
  // finish, so follow the finish the card actually has.
  const firstEditionSwap =
    hint === '1stEditionNormal'
      ? '1stEditionHolofoil'
      : hint === '1stEditionHolofoil'
        ? '1stEditionNormal'
        : null;
  if (firstEditionSwap !== null && available.includes(firstEditionSwap)) {
    return { variant: firstEditionSwap, warning: null };
  }

  const variant = available[0] ?? 'normal';
  const requested = variantRaw ?? hint;
  return { variant, warning: requested === null ? null : { requested } };
}

/**
 * Match a row inside a set's card list: collector number first (name as
 * tie-breaker for shared numbers), else unique name match. In reprint sets
 * whose platforms print the original numbers, a number match only counts when
 * the names agree (an original number can be another card's catalogue
 * number), and otherwise the normalized name decides; elsewhere a missing
 * number stays a problem so a same-named regular print is never marked owned
 * by mistake.
 */
export function matchCardInSet(
  row: Pick<ImportRow, 'name' | 'number' | 'variantHint' | 'variantRaw'>,
  cards: CardRef[],
  setId: string,
): CardMatch {
  const ciName = row.name?.trim().toLowerCase() ?? null;
  const reprintSet = ORIGINAL_NUMBER_REPRINT_SETS.has(setId);

  let candidates: CardRef[] = [];
  if (row.number !== null) {
    const key = numberKey(row.number);
    candidates = cards.filter((c) => numberKey(c.number) === key);
    if (reprintSet && row.name !== null) {
      const wanted = normalizeCardName(row.name);
      const agreeing = candidates.filter((c) => normalizeCardName(c.name) === wanted);
      candidates =
        agreeing.length > 0 ? agreeing : cards.filter((c) => normalizeCardName(c.name) === wanted);
    } else if (candidates.length > 1 && ciName) {
      const byName = candidates.filter((c) => c.name.trim().toLowerCase() === ciName);
      if (byName.length > 0) candidates = byName;
    }
  } else if (ciName) {
    candidates = cards.filter((c) => c.name.trim().toLowerCase() === ciName);
  }

  if (candidates.length === 0) return { status: 'no-card' };
  if (candidates.length > 1) return { status: 'ambiguous' };

  const card = candidates[0];
  const { variant, warning } = chooseVariant(row.variantHint, row.variantRaw, card.variants);
  return { status: 'matched', card, variant, variantWarning: warning };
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

/**
 * Resolve parsed rows to cards. Pure: the caller supplies the set list and a
 * loader for a set's cards. Unknown sets, empty sets and unmatched cards become
 * problems, never failures.
 */
export function resolveRows(
  rows: readonly ImportRow[],
  sets: SetRef[],
  cardsForSet: (setId: string) => CardRef[],
): ImportResolution {
  // Results carry the row's input index: the parser already put rows in
  // placement order (pkmnbindr sorts by position), which file lines don't keep.
  const matched: { order: number; value: MatchedImportRow }[] = [];
  const problems: { order: number; value: ImportProblem }[] = [];
  const rowsBySet = new Map<string, { row: ImportRow; order: number }[]>();

  rows.forEach((row, order) => {
    const resolution = resolveSetRef(row, sets);
    if (resolution.status !== 'resolved') {
      const detail =
        resolution.status === 'conflict'
          ? `set code and set name disagree: "${row.setCode}" vs "${row.setName}"`
          : `set not recognized: "${row.setCode ?? row.setName ?? '?'}"`;
      problems.push({ order, value: { line: row.line, detail } });
      return;
    }
    const setId = resolution.set.id;
    const group = rowsBySet.get(setId) ?? [];
    group.push({ row, order });
    rowsBySet.set(setId, group);
  });

  for (const [setId, setRows] of rowsBySet) {
    const cards = cardsForSet(setId);
    for (const { row, order } of setRows) {
      if (cards.length === 0) {
        problems.push({
          order,
          value: {
            line: row.line,
            detail: `set has no cards in the catalogue yet: ${sets.find((s) => s.id === setId)?.name ?? setId}`,
          },
        });
        continue;
      }
      const match = matchCardInSet(row, cards, setId);
      if (match.status === 'matched') {
        matched.push({
          order,
          value: {
            row,
            cardId: match.card.id,
            cardName: match.card.name,
            setId,
            variant: match.variant,
            variantWarning: match.variantWarning,
          },
        });
      } else {
        problems.push({
          order,
          value: {
            line: row.line,
            detail:
              match.status === 'no-card'
                ? `no card "${row.name ?? row.number}" in ${setId}`
                : `ambiguous match for "${row.name ?? row.number}" in ${setId}`,
          },
        });
      }
    }
  }

  // Back to input order: placement and the preview both follow it.
  const inInputOrder = <T>(list: { order: number; value: T }[]): T[] =>
    list.sort((a, b) => a.order - b.order).map((entry) => entry.value);
  return { matched: inInputOrder(matched), problems: inInputOrder(problems) };
}
