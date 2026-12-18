import { searchCardsByQuery } from '../cards';
import { openTestDb, seedCatalogue, type TestDb } from './helpers/nodeSqliteDb';

let t: TestDb;
beforeEach(() => {
  t = openTestDb();
  seedCatalogue(
    t.raw,
    [
      { id: 'zsv10.5b', name: 'Black Bolt', releaseDate: '2025-07-18', printedTotal: 86, ptcgoCode: 'BLK' },
      { id: 'sv1', name: 'Scarlet & Violet', releaseDate: '2023-03-31', printedTotal: 198, ptcgoCode: 'SVI' },
      { id: 'swsh12.5', name: 'Crown Zenith', releaseDate: '2023-01-20', printedTotal: 159, ptcgoCode: null },
    ],
    [
      { id: 'zsv10.5b-105', setId: 'zsv10.5b', number: '105', name: 'Seismitoad', variants: ['normal'] },
      { id: 'sv1-5', setId: 'sv1', number: '005', name: 'Seismitoad', variants: ['normal'] },
      { id: 'sv1-15', setId: 'sv1', number: '015', name: 'Pikachu', variants: ['normal'] },
      { id: 'sv1-1', setId: 'sv1', number: '001', name: 'Flabébé', variants: ['normal'] },
      { id: 'sv1-2', setId: 'sv1', number: '002', name: 'Black Bolt Fan', variants: ['normal'] },
      { id: 'swsh12.5-GG01', setId: 'swsh12.5', number: 'GG01', name: 'Snivy', variants: ['normal'] },
      { id: 'swsh12.5-TG12', setId: 'swsh12.5', number: 'TG12', name: 'Mew', variants: ['normal'] },
    ],
  );
});
afterEach(() => t.close());

const ids = async (query: string, limit?: number) =>
  (await searchCardsByQuery(t.db, query, limit)).map((hit) => hit.card.id);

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
