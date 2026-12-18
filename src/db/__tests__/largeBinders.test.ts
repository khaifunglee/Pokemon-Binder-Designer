import { openTestDb, seedBinder, seedCards, fillSlot, binderPockets, type TestDb } from './helpers/nodeSqliteDb';
import { createBinder, duplicateBinder } from '../binders';

// Ids are a counter by default; a test can queue a repeat to force a primary-key failure.
const mockIdQueue: string[] = [];
let mockIdCounter = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: () => mockIdQueue.shift() ?? `uuid-${++mockIdCounter}`,
}));

// 5,000 pockets x 8 slot columns = 40,000 bound parameters in a single insert,
// above SQLite's default 32,766 limit; one page per insert stays far below it.
const POCKETS = 5000;
const SLOTS_PER_PAGE_3X3 = 9;
const PAGES = Math.ceil(POCKETS / SLOTS_PER_PAGE_3X3);

let t: TestDb;
beforeEach(() => {
  t = openTestDb();
  mockIdQueue.length = 0;
});
afterEach(() => t.close());

const count = (sql: string, ...params: string[]) =>
  Number((t.raw.prepare(sql).get(...params) as { n: number }).n);

const pageCount = (binderId: string) => count('SELECT COUNT(*) AS n FROM pages WHERE binder_id = ?', binderId);
const slotCount = (binderId: string) =>
  count('SELECT COUNT(*) AS n FROM slots s JOIN pages p ON p.id = s.page_id WHERE p.binder_id = ?', binderId);

/** Pockets keyed by position so the copy can be compared with its source. */
function pocketsByPosition(binderId: string): Map<string, string> {
  const rows = t.raw
    .prepare(
      `SELECT p.page_index AS page_index, s.slot_index AS slot_index, s.card_id AS card_id, s.variant AS variant
       FROM slots s JOIN pages p ON p.id = s.page_id WHERE p.binder_id = ?`,
    )
    .all(binderId) as { page_index: number; slot_index: number; card_id: string | null; variant: string | null }[];
  return new Map(rows.map((r) => [`${r.page_index}:${r.slot_index}`, `${r.card_id}:${r.variant}`]));
}

describe('large binders', () => {
  it('duplicateBinder copies a 5,000-pocket collection binder', async () => {
    seedCards(t.raw, [{ id: 'c1', variants: ['normal', 'holo'] }]);
    seedBinder(t.raw, 'big', PAGES, false);
    // A few filled pockets across the binder, including the last page.
    fillSlot(t.raw, 'big-p0-s0', 'c1', 'normal');
    fillSlot(t.raw, 'big-p300-s4', 'c1', 'holo');
    fillSlot(t.raw, `big-p${PAGES - 1}-s8`, 'c1', 'normal');

    const copy = await duplicateBinder(t.db, 'big');

    expect(pageCount(copy.id)).toBe(PAGES);
    expect(slotCount(copy.id)).toBe(PAGES * SLOTS_PER_PAGE_3X3);
    expect(slotCount(copy.id)).toBeGreaterThanOrEqual(POCKETS);
    expect(pocketsByPosition(copy.id)).toEqual(pocketsByPosition('big'));
  });

  it('createBinder creates a binder of 5,000 pockets', async () => {
    const binder = await createBinder(t.db, { name: 'Huge', layout: '3x3', pageCount: PAGES });

    expect(pageCount(binder.id)).toBe(PAGES);
    expect(slotCount(binder.id)).toBe(PAGES * SLOTS_PER_PAGE_3X3);
  });

  it('duplicateBinder leaves nothing behind when an insert fails', async () => {
    seedBinder(t.raw, 'big', PAGES, false);
    const binderCountBefore = count('SELECT COUNT(*) AS n FROM binders');
    const pagesBefore = count('SELECT COUNT(*) AS n FROM pages');
    const slotsBefore = count('SELECT COUNT(*) AS n FROM slots');

    // duplicateBinder asks for 1 binder id, then one per page, then one per slot.
    // Make the very last slot reuse an existing slot id, so the failure lands in
    // the final chunk, after earlier chunks were already inserted.
    const totalIds = 1 + PAGES + PAGES * SLOTS_PER_PAGE_3X3;
    for (let i = 1; i < totalIds; i++) mockIdQueue.push(`dup-${i}`);
    mockIdQueue.push('big-p0-s0');

    await expect(duplicateBinder(t.db, 'big')).rejects.toThrow();

    expect(count('SELECT COUNT(*) AS n FROM binders')).toBe(binderCountBefore);
    expect(count('SELECT COUNT(*) AS n FROM pages')).toBe(pagesBefore);
    expect(count('SELECT COUNT(*) AS n FROM slots')).toBe(slotsBefore);
    expect(count("SELECT COUNT(*) AS n FROM binders WHERE id = 'dup-1'")).toBe(0);
    expect(binderPockets(t.raw, 'big')).toHaveLength(PAGES * SLOTS_PER_PAGE_3X3);
  });
});
