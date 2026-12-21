import { placedCardCountsQuery } from '../binders';
import { fillSlot, openTestDb, seedBinder, seedCards, type TestDb } from './helpers/nodeSqliteDb';

let t: TestDb;
beforeEach(() => {
  t = openTestDb();
});
afterEach(() => t.close());

describe('placedCardCountsQuery', () => {
  it('counts filled pockets per binder in one query and omits empty binders', async () => {
    seedCards(t.raw, [{ id: 'c1', variants: ['normal'] }]);
    seedBinder(t.raw, 'a', 2, true);
    seedBinder(t.raw, 'b', 1, true);
    seedBinder(t.raw, 'empty', 1, true);
    fillSlot(t.raw, 'a-p0-s0', 'c1', 'normal');
    fillSlot(t.raw, 'a-p1-s3', 'c1', 'normal');
    fillSlot(t.raw, 'b-p0-s0', 'c1', 'normal');

    const rows = await placedCardCountsQuery(t.db);
    const byBinder = Object.fromEntries(rows.map((row) => [row.binderId, row.placed]));
    expect(byBinder).toEqual({ a: 2, b: 1 });
  });
});
