import { openTestDb, seedBinder, seedCards, fillSlot, own, collectionRows, type TestDb } from './helpers/nodeSqliteDb';
import { deletePage, movePage, pageCardCount } from '../pageService';
import { UserFacingError } from '../../lib/userFacingError';

let t: TestDb;
beforeEach(() => {
  t = openTestDb();
  seedCards(t.raw, [{ id: 'c0', variants: ['normal'] }, { id: 'c1', variants: ['normal'] }, { id: 'c2', variants: ['normal'] }, { id: 'c3', variants: ['normal'] }]);
});
afterEach(() => t.close());

/** One card per page (slot 0), card cN on page N. */
function seedPagesWithCards(binderId: string, pageTotal: number): void {
  seedBinder(t.raw, binderId, pageTotal, false);
  for (let p = 0; p < pageTotal; p++) {
    fillSlot(t.raw, `${binderId}-p${p}-s0`, `c${p}`, 'normal');
    own(t.raw, `c${p}`, 'normal');
  }
}

function pageOrder(binderId: string): { id: string; page_index: number }[] {
  return t.raw
    .prepare('SELECT id, page_index FROM pages WHERE binder_id = ? ORDER BY page_index')
    .all(binderId)
    .map((r) => ({ ...(r as { id: string; page_index: number }) }));
}

function cardOnPage(pageId: string): string | null {
  const row = t.raw.prepare('SELECT card_id FROM slots WHERE page_id = ? AND slot_index = 0').get(pageId) as {
    card_id: string | null;
  };
  return row.card_id;
}

const updatedAt = (binderId: string) =>
  Number((t.raw.prepare('SELECT updated_at FROM binders WHERE id = ?').get(binderId) as { updated_at: number }).updated_at);

describe('movePage', () => {
  it('moves page 1 to the end with its cards, leaving indexes 0..3', () => {
    seedPagesWithCards('b', 4);
    movePage(t.db, 'b', 0, 3);
    const order = pageOrder('b');
    expect(order.map((p) => p.page_index)).toEqual([0, 1, 2, 3]);
    expect(order.map((p) => cardOnPage(p.id))).toEqual(['c1', 'c2', 'c3', 'c0']);
  });

  it('moves the last page to the front with its cards', () => {
    seedPagesWithCards('b', 4);
    movePage(t.db, 'b', 3, 0);
    const order = pageOrder('b');
    expect(order.map((p) => p.page_index)).toEqual([0, 1, 2, 3]);
    expect(order.map((p) => cardOnPage(p.id))).toEqual(['c3', 'c0', 'c1', 'c2']);
  });

  it('advances updated_at', () => {
    seedPagesWithCards('b', 3);
    movePage(t.db, 'b', 0, 2);
    expect(updatedAt('b')).toBeGreaterThan(0);
  });

  it('refuses a template binder', () => {
    seedPagesWithCards('b', 3);
    t.raw.prepare("UPDATE binders SET kind = 'template' WHERE id = 'b'").run();
    expect(() => movePage(t.db, 'b', 0, 2)).toThrow('collection binders only');
  });

  it('throws for a missing binder or an out-of-range index', () => {
    seedPagesWithCards('b', 3);
    expect(() => movePage(t.db, 'nope', 0, 1)).toThrow();
    expect(() => movePage(t.db, 'b', 0, 3)).toThrow();
    expect(pageOrder('b').map((p) => p.page_index)).toEqual([0, 1, 2]);
  });
});

describe('deletePage', () => {
  it('deletes page 0 of 3 and reindexes the rest with cards intact', () => {
    seedPagesWithCards('b', 3);
    deletePage(t.db, 'b', 'b-p0');
    const order = pageOrder('b');
    expect(order.map((p) => p.page_index)).toEqual([0, 1]);
    expect(order.map((p) => cardOnPage(p.id))).toEqual(['c1', 'c2']);
    const orphans = t.raw.prepare("SELECT count(*) AS n FROM slots WHERE page_id = 'b-p0'").get() as { n: number };
    expect(Number(orphans.n)).toBe(0);
  });

  it('leaves collection rows identical', () => {
    seedPagesWithCards('b', 3);
    const before = collectionRows(t.raw);
    deletePage(t.db, 'b', 'b-p1');
    expect(collectionRows(t.raw)).toEqual(before);
  });

  it('refuses to delete the only page', () => {
    seedPagesWithCards('b', 1);
    expect(() => deletePage(t.db, 'b', 'b-p0')).toThrow(UserFacingError);
    expect(() => deletePage(t.db, 'b', 'b-p0')).toThrow('A binder needs at least one page.');
    expect(pageOrder('b')).toHaveLength(1);
  });

  it('refuses a template binder', () => {
    seedPagesWithCards('b', 2);
    t.raw.prepare("UPDATE binders SET kind = 'template' WHERE id = 'b'").run();
    expect(() => deletePage(t.db, 'b', 'b-p0')).toThrow('collection binders only');
  });

  it('throws for a page that is not in the binder', () => {
    seedPagesWithCards('b', 2);
    seedBinder(t.raw, 'other', 2, false);
    expect(() => deletePage(t.db, 'b', 'other-p0')).toThrow();
    expect(() => deletePage(t.db, 'b', 'missing')).toThrow();
    expect(pageOrder('other')).toHaveLength(2);
  });

  it('advances updated_at', () => {
    seedPagesWithCards('b', 2);
    deletePage(t.db, 'b', 'b-p0');
    expect(updatedAt('b')).toBeGreaterThan(0);
  });
});

describe('pageCardCount', () => {
  it('counts only filled pockets', () => {
    seedBinder(t.raw, 'b', 2, false);
    fillSlot(t.raw, 'b-p0-s0', 'c0', 'normal');
    fillSlot(t.raw, 'b-p0-s4', 'c1', 'normal');
    expect(pageCardCount(t.db, 'b-p0')).toBe(2);
    expect(pageCardCount(t.db, 'b-p1')).toBe(0);
  });
});
