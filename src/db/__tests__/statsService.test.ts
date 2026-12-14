import { computeBinderStats } from '../statsService';
import { createTemplateBinder } from '../templateService';
import { fillSlot, openTestDb, seedBinder, seedCards, type TestDb } from './helpers/nodeSqliteDb';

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
