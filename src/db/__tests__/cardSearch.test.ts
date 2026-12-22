import { searchCards, searchCardsByQuery } from '../cards';
import { openTestDb, seedCatalogue, type TestDb } from './helpers/nodeSqliteDb';

let t: TestDb;
beforeEach(() => {
  t = openTestDb();
  seedCatalogue(
    t.raw,
    [
      { id: 'zsv10.5b', name: 'Black Bolt', releaseDate: '2025-07-18', printedTotal: 86, ptcgoCode: 'BLK' },
      { id: 'sv1', name: 'Scarlet & Violet', releaseDate: '2023-03-31', printedTotal: 198, ptcgoCode: 'SVI' },
      { id: 'sv3', name: 'Obsidian Flames', releaseDate: '2023-08-11', printedTotal: 197, ptcgoCode: 'SV3' },
      { id: 'sv03', name: 'Obsidian Flames (padded id)', releaseDate: '2023-08-11', printedTotal: 197, ptcgoCode: 'OBF' },
      { id: 'swsh1', name: 'Sword & Shield', releaseDate: '2020-02-07', printedTotal: 202, ptcgoCode: 'SSH' },
      { id: 'swsh10', name: 'Astral Radiance', releaseDate: '2022-05-27', printedTotal: 189, ptcgoCode: 'ASR' },
      { id: 'sv3pt5', name: '151', releaseDate: '2023-09-22', printedTotal: 165, ptcgoCode: 'MEW' },
      { id: 'swsh12.5', name: 'Crown Zenith', releaseDate: '2023-01-20', printedTotal: 159, ptcgoCode: null },
    ],
    [
      { id: 'zsv10.5b-105', setId: 'zsv10.5b', number: '105', name: 'Seismitoad', variants: ['normal'] },
      { id: 'sv1-5', setId: 'sv1', number: '005', name: 'Seismitoad', variants: ['normal'] },
      { id: 'sv1-15', setId: 'sv1', number: '015', name: 'Pikachu', variants: ['normal'] },
      { id: 'sv1-1', setId: 'sv1', number: '001', name: 'Flabébé', variants: ['normal'] },
      { id: 'sv1-2', setId: 'sv1', number: '002', name: 'Black Bolt Fan', variants: ['normal'] },
      { id: 'sv3-25', setId: 'sv3', number: '025', name: 'Pikachu', variants: ['normal'] },
      { id: 'sv03-6', setId: 'sv03', number: '006', name: 'Charizard ex', variants: ['normal'] },
      { id: 'swsh1-9', setId: 'swsh1', number: '009', name: 'Snorlax', variants: ['normal'] },
      { id: 'swsh10-9', setId: 'swsh10', number: '009', name: 'Snorlax', variants: ['normal'] },
      { id: 'sv3pt5-1', setId: 'sv3pt5', number: '001', name: 'Bulbasaur', variants: ['normal'] },
      { id: 'sv3pt5-151', setId: 'sv3pt5', number: '151', name: 'Mew', variants: ['normal'] },
      { id: 'swsh12.5-GG01', setId: 'swsh12.5', number: 'GG01', name: 'Snivy', variants: ['normal'] },
      { id: 'swsh12.5-TG12', setId: 'swsh12.5', number: 'TG12', name: 'Mew', variants: ['normal'] },
    ],
  );
});
afterEach(() => t.close());

const ids = async (query: string, limit?: number) =>
  (await searchCardsByQuery(t.db, query, limit)).map((hit) => hit.card.id);

// The catalogue's only accented letter is é (checked against a full sync: 21k cards, all sets). Curly
// apostrophes are folded too (below); the other non-ASCII characters are symbols (δ ♀ ♂ ☆) that
// neither fold changes.
describe('searchCardsByQuery accent folding', () => {
  beforeEach(() => {
    seedCatalogue(
      t.raw,
      [{ id: 'cafe', name: 'Café Série', releaseDate: '2020-01-01', printedTotal: 10, ptcgoCode: null }],
      [{ id: 'cafe-1', setId: 'cafe', number: '001', name: 'ÉCLAIR Pokémon', variants: ['normal'] }],
    );
  });

  it.each([
    ['flabebe', 'sv1-1'],
    ['pokemon', 'cafe-1'],
    ['eclair', 'cafe-1'],
    ['cafe serie', 'cafe-1'],
  ])('a plain query %s matches the accented name', async (query, expected) => {
    expect(await ids(query)).toContain(expected);
  });
});

describe('searchCardsByQuery apostrophe folding', () => {
  beforeEach(() => {
    seedCatalogue(
      t.raw,
      [{ id: 'bills', name: 'Misty’s Favourites', releaseDate: '2020-01-01', printedTotal: 10, ptcgoCode: null }],
      [{ id: 'bills-1', setId: 'bills', number: '001', name: 'Bill’s Analysis', variants: ['normal'] }],
    );
  });

  it.each(["bill's", 'bill’s', "misty's"])('the query %s matches a curly apostrophe', async (query) => {
    expect(await ids(query)).toEqual(['bills-1']);
  });
});

describe('searchCardsByQuery left curly apostrophe folding', () => {
  beforeEach(() => {
    seedCatalogue(
      t.raw,
      [{ id: 'left', name: 'Left Quotes', releaseDate: '2020-01-01', printedTotal: 10, ptcgoCode: null }],
      [{ id: 'left-1', setId: 'left', number: '001', name: 'Farfetch‘d', variants: ['normal'] }],
    );
  });

  it("the query farfetch'd matches a left curly apostrophe", async () => {
    expect(await ids("farfetch'd")).toEqual(['left-1']);
  });
});

describe('searchCardsByQuery zero-padded set ids', () => {
  it('sv3 finds the set whose id is sv03', async () => {
    expect(await ids('charizard sv3')).toEqual(['sv03-6']);
  });

  it('sv03 still finds sv03', async () => {
    expect(await ids('charizard sv03')).toEqual(['sv03-6']);
  });

  it('swsh1 matches swsh1 but not swsh10', async () => {
    expect(await ids('snorlax swsh1')).toEqual(['swsh1-9']);
  });
});

describe('searchCardsByQuery dotted set ids', () => {
  beforeEach(() => {
    seedCatalogue(
      t.raw,
      [{ id: 'sv03.5', name: '151 (dotted id)', releaseDate: '2023-09-22', printedTotal: 165, ptcgoCode: 'MEW' }],
      [
        { id: 'sv03.5-25', setId: 'sv03.5', number: '025', name: 'Pikachu', variants: ['normal'] },
        { id: 'sv03.5-151', setId: 'sv03.5', number: '151', name: 'Mew', variants: ['normal'] },
      ],
    );
  });

  it.each(['sv3.5', 'sv03.5', 'SV3.5'])('%s returns the cards of set sv03.5', async (query) => {
    expect(await ids(query)).toEqual(['sv03.5-25', 'sv03.5-151']);
  });

  it('combines with a name and a number', async () => {
    // Pikachu matches "mew" through the set code, so Mew leads only if its own name still ranks it.
    expect(await ids('mew sv3.5')).toEqual(['sv03.5-151', 'sv03.5-25']);
    expect(await ids('sv3.5 25')).toEqual(['sv03.5-25']);
  });

  it('sv3 does not reach the dotted set', async () => {
    expect(await ids('sv3')).not.toEqual(expect.arrayContaining(['sv03.5-25']));
    expect(await ids('pikachu sv3')).toEqual(['sv3-25']);
  });
});

describe('searchCardsByQuery', () => {
  it('finds seismitoad 105/086 in Black Bolt only', async () => {
    expect(await ids('seismitoad 105/086')).toEqual(['zsv10.5b-105']);
  });

  it('applies the printed total filter', async () => {
    expect(await ids('seismitoad 105/100')).toEqual([]);
  });

  it('finds by name alone, newest set first', async () => {
    expect(await ids('seismitoad')).toEqual(['zsv10.5b-105', 'sv1-5']);
  });

  it('finds through the set name and the set code', async () => {
    expect(await ids('black bolt seismitoad')).toEqual(['zsv10.5b-105']);
    expect(await ids('blk seismitoad')).toEqual(['zsv10.5b-105']);
  });

  it('ranks a name match above a set-name-only match', async () => {
    const result = await ids('black bolt');
    expect(result[0]).toBe('sv1-2');
    expect(result).toContain('zsv10.5b-105');
  });

  it('matches a number token alone, ignoring leading zeros', async () => {
    expect(await ids('5')).toEqual(['sv1-5']);
    expect(await ids('105/086')).toEqual(['zsv10.5b-105']);
  });

  it('matches prefixed numbers without a total', async () => {
    expect(await ids('TG12')).toEqual(['swsh12.5-TG12']);
    expect(await ids('gg01')).toEqual(['swsh12.5-GG01']);
  });

  it('lets a code-like token match the set code as well as a number', async () => {
    expect(await ids('Pikachu sv3')).toEqual(['sv3-25']);
    expect(await ids('sv3')).toContain('sv3-25');
  });

  it('lets 151 match the set named 151 and card number 151', async () => {
    const result = await ids('151');
    expect(result).toContain('sv3pt5-151');
    expect(result).toContain('sv3pt5-1');
  });

  it('treats wildcards and quotes as literal text', async () => {
    expect(await ids('%')).toEqual([]);
    expect(await ids('_')).toEqual([]);
    expect(await ids("pika' OR 1=1 --")).toEqual([]);
    expect(await ids('\\')).toEqual([]);
  });

  it('folds accents both ways', async () => {
    expect(await ids('flabebe')).toEqual(['sv1-1']);
    expect(await ids('flabébé')).toEqual(['sv1-1']);
  });

  it('returns nothing for a blank query and respects the limit', async () => {
    expect(await ids('   ')).toEqual([]);
    expect(await ids('seismitoad', 1)).toHaveLength(1);
  });

  it('reports the set name and release date', async () => {
    const [hit] = await searchCardsByQuery(t.db, 'seismitoad 105');
    expect(hit.setName).toBe('Black Bolt');
    expect(hit.setReleaseDate).toBe('2025-07-18');
  });
});

describe('searchCards (mirror capture)', () => {
  beforeEach(() => {
    seedCatalogue(
      t.raw,
      [{ id: 'fold', name: 'Folding', releaseDate: '2020-01-01', printedTotal: 10, ptcgoCode: null }],
      [
        { id: 'fold-1', setId: 'fold', number: '001', name: 'Bill’s Analysis', variants: ['normal'] },
        { id: 'fold-2', setId: 'fold', number: '002', name: 'Pokémon Center', variants: ['normal'] },
      ],
    );
  });

  it.each([
    ["bill's", 'fold-1'],
    ['bill’s', 'fold-1'],
    ['pokemon', 'fold-2'],
    ['POKÉMON', 'fold-2'],
  ])('the name %s is found', async (name, expected) => {
    expect((await searchCards(t.db, { name })).map((card) => card.id)).toEqual([expected]);
  });
});

describe('searchCards (mirror capture) wildcards, order and limit', () => {
  const found = async (name: string, limit?: number) =>
    (await searchCards(t.db, { name, limit })).map((card) => card.id);

  const seedExtras = () =>
    seedCatalogue(
      t.raw,
      [{ id: 'extra', name: 'Extras', releaseDate: '2020-01-01', printedTotal: 20, ptcgoCode: null }],
      [
        { id: 'extra-1', setId: 'extra', number: '001', name: '100% Effort', variants: ['normal'] },
        { id: 'extra-2', setId: 'extra', number: '002', name: 'Under_score', variants: ['normal'] },
        { id: 'extra-10', setId: 'extra', number: '010', name: 'Eevee', variants: ['normal'] },
        { id: 'extra-9', setId: 'extra', number: '9', name: 'Eevee', variants: ['normal'] },
        { id: 'extra-12', setId: 'extra', number: '012', name: 'Abra Eevee', variants: ['normal'] },
      ],
    );

  it.each(['%', '_'])('%s matches no ordinary name', async (name) => {
    expect(await found(name)).toEqual([]);
  });

  it.each([
    ['%', 'extra-1'],
    ['_', 'extra-2'],
  ])('%s matches only a name containing it', async (name, expected) => {
    seedExtras();
    expect(await found(name)).toEqual([expected]);
  });

  it('orders by name, then numerically by number', async () => {
    seedExtras();
    expect(await found('eevee')).toEqual(['extra-12', 'extra-9', 'extra-10']);
  });

  it('honours the limit', async () => {
    seedExtras();
    expect(await found('eevee', 2)).toEqual(['extra-12', 'extra-9']);
  });
});
