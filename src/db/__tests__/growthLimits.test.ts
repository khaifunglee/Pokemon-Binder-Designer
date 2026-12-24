/**
 * Every path that adds pages keeps the database small enough for its backup to be restored.
 */
import { MAX_ROWS } from '../../lib/backup/validate';
import { MAX_GROWN_SLOT_ROWS } from '../../lib/import/limits';
import { UserFacingError } from '../../lib/userFacingError';
import { addPages, createBinder, duplicateBinder } from '../binders';
import { applyOrganizePlan, buildOrganizePlan } from '../organize';
import { unstackVariants } from '../stackingService';
import { fillSlot, openTestDb, own, seedBinder, seedCards, type TestDb } from './helpers/nodeSqliteDb';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `uuid-${++n}` };
});

let t: TestDb;
beforeEach(() => {
  t = openTestDb();
});
afterEach(() => t.close());

const count = (table: 'binders' | 'pages' | 'slots') =>
  Number((t.raw.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n);

/** Empty slot rows elsewhere, bringing the whole table to `total`. */
function padSlotRows(total: number): void {
  const filler = total - count('slots');
  seedBinder(t.raw, 'filler', 0, false);
  t.raw.prepare("INSERT INTO pages (id, binder_id, page_index) VALUES ('fp', 'filler', 0)").run();
  t.raw.exec(`
    WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i + 1 < ${filler})
    INSERT INTO slots (id, page_id, slot_index) SELECT 'f' || i, 'fp', i FROM n;`);
}

const snapshot = () => ({ binders: count('binders'), pages: count('pages'), slots: count('slots') });

function expectRefused(work: () => unknown): void {
  const before = snapshot();
  expect(work).toThrow(UserFacingError);
  expect(work).toThrow('too big to back up');
  expect(snapshot()).toEqual(before);
}

async function expectRefusedAsync(work: () => Promise<unknown>): Promise<void> {
  const before = snapshot();
  await expect(work()).rejects.toThrow('too big to back up');
  expect(snapshot()).toEqual(before);
}

it('leaves headroom under the number of rows a restore accepts', () => {
  expect(MAX_GROWN_SLOT_ROWS).toBe(80_000);
  expect(MAX_ROWS).toBe(100_000);
});

it('createBinder refuses a binder past the limit', async () => {
  padSlotRows(MAX_GROWN_SLOT_ROWS - 8);
  await expectRefusedAsync(() => createBinder(t.db, { name: 'New', layout: '3x3' }));
});

it('addPages allows the page that lands on the limit and refuses the next', async () => {
  seedBinder(t.raw, 'b1', 1, false);
  padSlotRows(MAX_GROWN_SLOT_ROWS - 9);
  await addPages(t.db, 'b1');
  expect(count('slots')).toBe(MAX_GROWN_SLOT_ROWS);
  await expectRefusedAsync(() => addPages(t.db, 'b1'));
});

it('duplicateBinder refuses a copy past the limit', async () => {
  seedBinder(t.raw, 'b1', 2, false);
  padSlotRows(MAX_GROWN_SLOT_ROWS - 17);
  await expectRefusedAsync(() => duplicateBinder(t.db, 'b1'));
});

it('a sort that needs a new page is refused past the limit', () => {
  seedCards(t.raw, [
    { id: 'fire', variants: ['normal'] },
    { id: 'water', variants: ['normal'] },
  ]);
  t.raw.exec(`UPDATE cards SET types = '["Fire"]' WHERE id = 'fire'`);
  t.raw.exec(`UPDATE cards SET types = '["Water"]' WHERE id = 'water'`);
  seedBinder(t.raw, 'b1', 1, false);
  for (let s = 0; s < 9; s++) fillSlot(t.raw, `b1-p0-s${s}`, s === 0 ? 'water' : 'fire', 'normal');
  padSlotRows(MAX_GROWN_SLOT_ROWS);
  const plan = buildOrganizePlan(t.db, 'b1', 'energy-type');
  expect(plan.pagesToAdd).toBe(1);

  expectRefused(() => applyOrganizePlan(t.db, plan));
});

it('unstacking that needs a new page is refused past the limit and keeps stacking on', () => {
  seedCards(t.raw, [{ id: 'c1', variants: ['normal', 'holofoil'] }]);
  seedBinder(t.raw, 'b1', 1, true);
  for (let s = 0; s < 9; s++) fillSlot(t.raw, `b1-p0-s${s}`, 'c1', 'normal');
  own(t.raw, 'c1', 'normal');
  own(t.raw, 'c1', 'holofoil');
  padSlotRows(MAX_GROWN_SLOT_ROWS);

  expectRefused(() => unstackVariants(t.db, 'b1'));
  expect(t.raw.prepare("SELECT variant_stacking AS v FROM binders WHERE id = 'b1'").get()).toMatchObject({ v: 1 });
});
