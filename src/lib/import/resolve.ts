import type { StackSlot } from '../binder/stacking';
import { ORIGINAL_NUMBER_REPRINT_SETS, SET_ALIASES, cleanSetName } from './setAliases';
import type {
  ImportProblem,
  ImportResolution,
  ImportRow,
  MatchedImportRow,
  VariantWarning,
} from './types';

export type { VariantWarning };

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
 * Lookups over the catalogue's sets, built once per import so each row's set
 * costs a few map reads instead of a scan (with name cleaning) of every set.
 */
export interface SetIndex {
  /** Lowercased id or name -> the first set (in catalogue order) with that id or name. */
  exact: Map<string, SetRef>;
  /** Lowercased ptcgo code -> every set holding it. */
  byCode: Map<string, SetRef[]>;
  /** Cleaned name -> the first set with that cleaned name. */
  byCleanedName: Map<string, SetRef>;
  /** Exact id -> set, for alias targets. */
  byId: Map<string, SetRef>;
}

const ci = (s: string) => s.trim().toLowerCase();

const setFirst = <K, V>(map: Map<K, V>, key: K, value: V) => {
  if (!map.has(key)) map.set(key, value);
};

export function buildSetIndex(sets: readonly SetRef[]): SetIndex {
  const index: SetIndex = {
    exact: new Map(),
    byCode: new Map(),
    byCleanedName: new Map(),
    byId: new Map(),
  };
  for (const set of sets) {
    setFirst(index.exact, ci(set.id), set);
    setFirst(index.exact, ci(set.name), set);
    if (set.ptcgoCode !== null) {
      const code = ci(set.ptcgoCode);
      const holders = index.byCode.get(code) ?? [];
      holders.push(set);
      index.byCode.set(code, holders);
    }
    setFirst(index.byCleanedName, cleanSetName(set.name), set);
    setFirst(index.byId, set.id, set);
  }
  return index;
}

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
function resolveSetValue(value: string, index: SetIndex): SetRef | null {
  const needle = ci(value);

  const exact = index.exact.get(needle);
  const codeMatches = index.byCode.get(needle) ?? [];
  if (exact) return codeMatches.some((s) => s.id !== exact.id) ? null : exact;
  if (codeMatches.length === 1) return codeMatches[0];

  const cleaned = cleanSetName(value);
  if (cleaned === '') return null;
  const byCleanedName = index.byCleanedName.get(cleaned);
  if (byCleanedName) return byCleanedName;

  const aliasTarget = SET_ALIASES.get(cleaned);
  if (aliasTarget === undefined) return null;
  return index.byId.get(aliasTarget) ?? null;
}

/**
 * Resolve which set a row refers to. The set code and the set name are
 * resolved independently: when both name a set and they differ, the row is a
 * conflict rather than a guess, because either one could be the wrong set.
 */
export function resolveSetRef(
  row: Pick<ImportRow, 'setCode' | 'setName'>,
  index: SetIndex,
): SetResolution {
  const byCode = row.setCode ? resolveSetValue(row.setCode, index) : null;
  const byName = row.setName ? resolveSetValue(row.setName, index) : null;
  if (byCode && byName && byCode.id !== byName.id) return { status: 'conflict' };
  const set = byCode ?? byName;
  return set ? { status: 'resolved', set } : { status: 'unrecognized' };
}

/**
 * Every row's set, resolved once per import (parallel to `rows`). Files repeat
 * the same few sets, so each distinct code/name pair is resolved only once.
 * The caller loads cards for the resolved sets, then hands these to
 * resolveRows so the work is not done twice.
 */
export function resolveRowSets(
  rows: readonly Pick<ImportRow, 'setCode' | 'setName'>[],
  sets: readonly SetRef[],
): SetResolution[] {
  const index = buildSetIndex(sets);
  const seen = new Map<string, SetResolution>();
  return rows.map((row) => {
    const key = JSON.stringify([row.setCode, row.setName]);
    let resolution = seen.get(key);
    if (resolution === undefined) {
      resolution = resolveSetRef(row, index);
      seen.set(key, resolution);
    }
    return resolution;
  });
}

export type CardMatch =
  | { status: 'matched'; card: CardRef; variant: string; variantWarning: VariantWarning | null }
  | { status: 'no-card' }
  /** The number found this card, but the row's name belongs to another card. */
  | { status: 'name-mismatch'; card: CardRef }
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
 * A file can have thousands of rows for one set, and every numberless row
 * compares against every card, so each card's name is normalised only once.
 */
const normalizedCardNames = new WeakMap<CardRef, string>();

function normalizedNameOf(card: CardRef): string {
  let normalized = normalizedCardNames.get(card);
  if (normalized === undefined) {
    normalized = normalizeCardName(card.name);
    normalizedCardNames.set(card, normalized);
  }
  return normalized;
}

/** Drops (...) and [...] parts in one pass; a regex would backtrack on "((((". */
function dropBracketed(text: string): string {
  let depth = 0;
  let kept = '';
  for (const ch of text) {
    if (ch === '(' || ch === '[') depth++;
    else if ((ch === ')' || ch === ']') && depth > 0) depth--;
    else if (depth === 0) kept += ch;
  }
  return kept;
}

/**
 * Name form for the number-match check: accents, bracketed notes, a trailing
 * " - 001" style suffix and punctuation are gone, spaces collapsed. Every
 * pattern is a single character or class, so none can backtrack on a long run.
 */
function agreementForm(raw: string): string {
  const folded = normalizeCardName(raw).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const withoutNotes = dropBracketed(folded);
  const suffixAt = withoutNotes.indexOf(' - ');
  const head = suffixAt === -1 ? withoutNotes : withoutNotes.slice(0, suffixAt);
  return head
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Whether a row's name and a catalogue card name can be the same card. Lenient
 * on purpose: equal after cleaning, or one name's words appear inside the
 * other's as whole consecutive words ("Rhydon" in "Brock's Rhydon"). Exports
 * word names differently, but never as a different Pokémon.
 */
export function namesAgree(rowName: string, cardName: string): boolean {
  const a = agreementForm(rowName);
  const b = agreementForm(cardName);
  if (a === '' || b === '') return false;
  return a === b || ` ${a} `.includes(` ${b} `) || ` ${b} `.includes(` ${a} `);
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
      const agreeing = candidates.filter((c) => normalizedNameOf(c) === wanted);
      candidates =
        agreeing.length > 0 ? agreeing : cards.filter((c) => normalizedNameOf(c) === wanted);
    } else if (candidates.length > 1 && ciName) {
      const byName = candidates.filter((c) => c.name.trim().toLowerCase() === ciName);
      if (byName.length > 0) candidates = byName;
    }
  } else if (row.name !== null) {
    const wanted = normalizeCardName(row.name);
    if (wanted !== '') candidates = cards.filter((c) => normalizedNameOf(c) === wanted);
  }

  if (candidates.length === 0) return { status: 'no-card' };
  if (candidates.length > 1) return { status: 'ambiguous' };

  const card = candidates[0];
  // Outside reprint sets (handled above) a number alone can point at the wrong
  // card, so a row that also names its card must name this one.
  if (!reprintSet && row.number !== null && row.name !== null && !namesAgree(row.name, card.name)) {
    return { status: 'name-mismatch', card };
  }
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
 * loader for a set's cards, and may pass the rows' set resolutions from
 * resolveRowSets when it already computed them. Unknown sets, empty sets and
 * unmatched cards become problems, never failures.
 */
export function resolveRows(
  rows: readonly ImportRow[],
  sets: readonly SetRef[],
  cardsForSet: (setId: string) => CardRef[],
  rowSets: readonly SetResolution[] = resolveRowSets(rows, sets),
): ImportResolution {
  if (rowSets.length !== rows.length) {
    throw new Error('resolveRows: set resolutions do not line up with the rows');
  }

  // Results carry the row's input index: the parser already put rows in
  // placement order (pkmnbindr sorts by position), which file lines don't keep.
  const matched: { order: number; value: MatchedImportRow }[] = [];
  const problems: { order: number; value: ImportProblem }[] = [];
  const rowsBySet = new Map<string, { set: SetRef; rows: { row: ImportRow; order: number }[] }>();

  rows.forEach((row, order) => {
    const resolution = rowSets[order];
    if (resolution.status !== 'resolved') {
      const detail =
        resolution.status === 'conflict'
          ? `set code and set name disagree: "${row.setCode}" vs "${row.setName}"`
          : `set not recognized: "${row.setCode ?? row.setName ?? '?'}"`;
      problems.push({ order, value: { line: row.line, detail } });
      return;
    }
    const set = resolution.set;
    const group = rowsBySet.get(set.id) ?? { set, rows: [] };
    group.rows.push({ row, order });
    rowsBySet.set(set.id, group);
  });

  for (const [setId, { set, rows: setRows }] of rowsBySet) {
    const cards = cardsForSet(setId);
    for (const { row, order } of setRows) {
      if (cards.length === 0) {
        problems.push({
          order,
          value: {
            line: row.line,
            detail: `set has no cards in the catalogue yet: ${set.name}`,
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
      } else if (match.status === 'name-mismatch') {
        problems.push({
          order,
          value: {
            line: row.line,
            detail: `#${row.number} in ${set.name} is ${match.card.name}, not ${row.name}`,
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
