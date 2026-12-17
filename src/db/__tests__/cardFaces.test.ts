import { openTestDb, seedCards, type TestDb } from './helpers/nodeSqliteDb';
import { readCardFacesSync } from '../cards';

let t: TestDb;
beforeEach(() => {
  t = openTestDb();
});
afterEach(() => t.close());

describe('readCardFacesSync', () => {
  it('reads every card when the ids span several query chunks', () => {
    const ids = Array.from({ length: 1200 }, (_, i) => `c${i}`);
    seedCards(t.raw, ids.map((id) => ({ id, variants: ['normal'] })));
    t.raw.prepare("UPDATE cards SET image_small_uri = 'https://img/c7.png' WHERE id = 'c7'").run();

    const faces = readCardFacesSync(t.db, [...ids, 'c7', 'missing']);

    expect(faces.size).toBe(1200);
    expect(faces.get('c7')).toEqual({ name: 'c7', number: 'c7', imageSmallUri: 'https://img/c7.png' });
    expect(faces.get('c1199')).toEqual({ name: 'c1199', number: 'c1199', imageSmallUri: null });
    expect(faces.has('missing')).toBe(false);
  });

  it('returns an empty map for no ids', () => {
    expect(readCardFacesSync(t.db, []).size).toBe(0);
  });
});
