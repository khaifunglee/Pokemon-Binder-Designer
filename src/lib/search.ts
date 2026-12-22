/**
 * Card-name search normalization for SQLite LIKE queries. Kept pure;
 * the DB layer wraps the result in drizzle's like().
 */

/** Collapse whitespace; empty result means "no name filter". */
export function normalizeQuery(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

/** Escape LIKE wildcards in user input (paired with ESCAPE '\'). */
export function escapeLike(input: string): string {
  return input.replace(/[\\%_]/g, (m) => `\\${m}`);
}

/** Substring-match pattern for a user query, or null for no filter. */
export function likePattern(raw: string): string | null {
  const normalized = normalizeQuery(raw);
  if (normalized === '') return null;
  return `%${escapeLike(normalized)}%`;
}

/** A collector-number search term such as `105`, `105/086`, `TG12` or `SWSH050`. */
export interface NumberToken {
  /** Uppercase letter prefix, '' when the number is plain digits. */
  prefix: string;
  /** Digits without leading zeros ('0' when the digits were all zeros). */
  digits: string;
  /** Printed set total from `/total`, or null when none was typed. */
  total: number | null;
}

export interface ParsedSearch {
  /** Folded (lowercase, accent-free) words that must appear in the card name, set name or set code. */
  words: string[];
  number: NumberToken | null;
  /**
   * The number token's folded text when it could also be a word (`sv3`, `151`, but not `105/086`),
   * so it can match a set code or set name as well as a collector number. Null otherwise.
   */
  numberAsWord: string | null;
}

/**
 * Lowercase, strip accents and straighten curly apostrophes, so "Pokémon" equals "pokemon" and
 * "Bill’s" equals "bill's" whichever apostrophe the keyboard or the catalogue uses.
 */
export function foldText(raw: string): string {
  return raw.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[‘’]/g, "'").toLowerCase();
}

// At most 4 prefix letters: real prefixes are TG, GG, SWSH, SVP; longer tokens are names ("Porygon2").
const NUMBER_TOKEN = /^([A-Za-z]{0,4})(\d{1,4})(?:\/(\d{1,4}))?$/;

function stripZeros(digits: string): string {
  return digits.replace(/^0+(?=.)/, '');
}

/** Cap on search words: each one adds LIKE conditions to the SQL, so a pasted wall of text must not build a huge query. */
export const MAX_SEARCH_WORDS = 6;

/** Matches the maxLength on every search box; the parser caps words as the second line of defence. */
export const SEARCH_INPUT_MAX_LENGTH = 80;

/** Splits a query into one optional number token and the remaining words. */
export function parseSearchQuery(raw: string): ParsedSearch {
  const words: string[] = [];
  let number: NumberToken | null = null;
  let numberAsWord: string | null = null;
  for (const part of normalizeQuery(raw).split(' ')) {
    if (part === '') continue;
    const match: RegExpExecArray | null = number === null ? NUMBER_TOKEN.exec(part) : null;
    if (match) {
      number = {
        prefix: match[1].toUpperCase(),
        digits: stripZeros(match[2]),
        total: match[3] === undefined ? null : Number(match[3]),
      };
      numberAsWord = match[3] === undefined ? foldText(part) : null;
    } else if (words.length < MAX_SEARCH_WORDS) {
      words.push(foldText(part));
    }
  }
  return { words, number, numberAsWord };
}

/** Does a stored collector number equal the token (leading zeros ignored, prefix must match)? */
export function numberMatches(cardNumber: string, token: NumberToken): boolean {
  const match = /^([A-Za-z]*)(\d+)$/.exec(cardNumber.trim());
  if (!match) return false;
  return match[1].toUpperCase() === token.prefix && stripZeros(match[2]) === token.digits;
}

/** Uppercase stored forms a number can take (zero-padded up to 4 digits), for a SQL `IN` list. */
export function numberForms(token: NumberToken): string[] {
  const forms: string[] = [];
  for (let width = token.digits.length; width <= 4; width++) {
    forms.push(`${token.prefix}${token.digits.padStart(width, '0')}`);
  }
  return forms;
}

/**
 * Lowercase set-id forms a code-like token can take, for a SQL `IN` list. TCGdex zero-pads some
 * ids (`sv03`) but not others (`swsh10`), so `sv3` must reach `sv03` while `swsh1` stays off `swsh10`.
 * Only zeros after the letter prefix are added, so the forms never grow a different number.
 */
export function setIdForms(token: NumberToken): string[] {
  return numberForms(token).map((form) => form.toLowerCase());
}

// A set id with a decimal point (`sv3.5`, `swsh4.5`, `sv10.5b`). The letter prefix is required, so
// a bare "3.5" or a name like "mr." never counts.
const DOTTED_SET_ID = /^([a-z]{1,4})(\d{1,4})(\.\d{1,2}[a-z]{0,2})$/;

/**
 * Set-id forms for a folded search word that looks like a dotted set id, or null when it doesn't.
 * Such a word is never a collector number. Only the part before the point is zero-padded, as in
 * `setIdForms`, so `sv3.5` reaches the stored id `sv03.5`.
 */
export function dottedSetIdForms(word: string): string[] | null {
  const match = DOTTED_SET_ID.exec(word);
  if (!match) return null;
  const [, prefix, digits, suffix] = match;
  return setIdForms({ prefix, digits: stripZeros(digits), total: null }).map((form) => `${form}${suffix}`);
}

/** In-memory filter for one already-loaded set; an empty query keeps everything. */
export function filterByTextAndNumber<T>(
  items: readonly T[],
  raw: string,
  read: (item: T) => { name: string; number: string },
): T[] {
  const { words, number } = parseSearchQuery(raw);
  if (words.length === 0 && number === null) return [...items];
  return items.filter((item) => {
    const { name, number: cardNumber } = read(item);
    const folded = foldText(name);
    // A dotted set id says which set, and the set is already chosen here; no card name holds one.
    const nameWords = words.filter((word) => dottedSetIdForms(word) === null);
    if (!nameWords.every((word) => folded.includes(word))) return false;
    return number === null || numberMatches(cardNumber, number);
  });
}
