import { readFileSync } from 'fs';
import { join } from 'path';
import type { CardRef, SetRef } from '../resolve';
import { ORIGINAL_NUMBER_REPRINT_SETS, SET_ALIASES, cleanSetName } from '../setAliases';

const snapshot = JSON.parse(
  readFileSync(join(__dirname, '../__fixtures__', 'catalogue-snapshot.json'), 'utf8'),
) as { sets: SetRef[]; cards: Record<string, CardRef[]> };

describe('cleanSetName', () => {
  it.each([
    ['SWSH08: Fusion Strike', 'fusion strike'],
    ['SV: Black Bolt', 'black bolt'],
    ['30th Celebration: Classic Collection', '30th celebration classic collection'],
    ['ME: 30th Celebration Classic Collection', '30th celebration classic collection'],
    ['Scarlet & Violet', 'scarlet and violet'],
    ["McDonald's Collection 2026", 'mcdonalds collection 2026'],
    ['Pokémon GO', 'pokemon go'],
    ['Poke\u0301mon GO', 'pokemon go'],
  ])('%s -> %s', (raw, cleaned) => {
    expect(cleanSetName(raw)).toBe(cleaned);
  });
});

describe('catalogue snapshot references', () => {
  const setIds = new Set(snapshot.sets.map((s) => s.id));

  it('has every alias target', () => {
    for (const target of SET_ALIASES.values()) expect(setIds.has(target)).toBe(true);
  });

  it('has every original-number reprint set', () => {
    for (const id of ORIGINAL_NUMBER_REPRINT_SETS) expect(setIds.has(id)).toBe(true);
  });
});
