import { computeBinderStats, loadOwnedList } from '../statsService';
import { createTemplateBinder } from '../templateService';
import { fillSlot, openTestDb, seedBinder, seedCards, seedCatalogue, type TestDb } from './helpers/nodeSqliteDb';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `uuid-${++n}` };
});

let t: TestDb;
beforeEach(() => {
  t = openTestDb();
});
afterEach(() => t.close());

describe('computeBinderStats', () => {
  it('reports a template binder without any sets, so no prices get refreshed for it', async () => {
    seedCards(t.raw, [
      { id: 'c1', variants: ['normal'] },
      { id: 'c2', variants: ['normal'] },
    ]);
    const id = await createTemplateBinder(t.db, {
      name: 'T',
      layout: '3x3',
      scope: { type: 'set', setId: 'set1', mode: 'complete' },
    });

    const stats = await computeBinderStats(t.db, id);

    expect(stats.isTemplate).toBe(true);
    expect(stats.summary.sets).toEqual([]);
    expect(stats.summary.total).toBe(0);
  });

  it('still computes completion for a collection binder', async () => {
    seedCards(t.raw, [{ id: 'c1', variants: ['normal'] }]);
    seedBinder(t.raw, 'b1', 1, false);
    fillSlot(t.raw, 'b1-p0-s0', 'c1', 'normal');

    const stats = await computeBinderStats(t.db, 'b1');

    expect(stats.isTemplate).toBe(false);
    expect(stats.summary.sets.map((set) => set.setId)).toEqual(['set1']);
  });
});

describe('loadOwnedList', () => {
  function seedOwnedBinder(): void {
    seedCatalogue(
      t.raw,
      [{ id: 'sv1', releaseDate: '2023-03-31' }],
      [
        { id: 'sv1-1', setId: 'sv1', number: '1', name: 'Alpha', variants: ['normal', 'reverse'] },
        { id: 'sv1-2', setId: 'sv1', number: '2', name: 'Beta', variants: ['normal'] },
      ],
    );
    seedBinder(t.raw, 'b1', 1, false);
    fillSlot(t.raw, 'b1-p0-s0', 'sv1-1', 'normal');
    fillSlot(t.raw, 'b1-p0-s1', 'sv1-1', 'reverse');
  }

  it('returns one row per filled pocket', async () => {
    seedOwnedBinder();

    const rows = await loadOwnedList(t.db, 'b1');

    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.slotId).sort()).toEqual(['b1-p0-s0', 'b1-p0-s1']);
    expect(rows[0]).toMatchObject({
      cardId: 'sv1-1',
      name: 'Alpha',
      number: '1',
      setId: 'sv1',
      setName: 'sv1',
      releaseDate: '2023-03-31',
    });
  });

  it('makes no network request', async () => {
    seedOwnedBinder();
    const originalFetch = global.fetch;
    const fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    try {
      await loadOwnedList(t.db, 'b1');
    } finally {
      global.fetch = originalFetch;
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
