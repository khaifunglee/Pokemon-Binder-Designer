/**
 * Set names differ between import platforms and TCGdex. These helpers
 * normalise a platform's name and map the ones that still differ by wording.
 */

/**
 * Compare form for set names. A platform code prefix ("SWSH08: ") is dropped
 * only when it is uppercase/digits, so a real name that contains a colon
 * ("30th Celebration: Classic Collection") keeps its words.
 */
export function cleanSetName(raw: string): string {
  return raw
    .replace(/^[A-Z0-9]{1,8}:\s+/, '')
    // Accents are split off and removed, so "Pokémon" and "Pokemon" compare the same.
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9 ]/g, '')
    .replace(/ +/g, ' ')
    .trim();
}

/** Cleaned platform set name -> TCGdex set id, for names cleaning cannot reconcile. */
export const SET_ALIASES: ReadonlyMap<string, string> = new Map([
  ['scarlet and violet base set', 'sv01'],
  ['mega evolution promo', 'mep'],
  ['mega evolution black star promos', 'mep'],
  ['30th celebration classic collection', '30th-c'],
  ['mega evolution energies', 'mee'],
]);

/**
 * Reprint sets whose cards keep their original number from the first print,
 * so a row's number can differ from this catalogue's number.
 */
export const ORIGINAL_NUMBER_REPRINT_SETS: ReadonlySet<string> = new Set(['30th-c', 'cel25cc']);
