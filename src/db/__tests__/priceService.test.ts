import { openTestDb, seedCatalogue, type TestDb } from './helpers/nodeSqliteDb';
import { findStalePriceIds, refreshPriceBatch } from '../priceService';
import type { DexCardDetail } from '../../lib/tcgdex/types';
import type { SettledDetails } from '../../lib/tcgdex/api';

let t: TestDb;
beforeEach(() => {
  t = openTestDb();
  seedCatalogue(
    t.raw,
    [{ id: 's1', releaseDate: '2026-01-01' }],
    ['a', 'b', 'c'].map((letter) => ({
      id: `s1-${letter}`,
      setId: 's1',
      number: letter,
      name: `Card ${letter}`,
      variants: ['normal'],
    })),
  );
});
afterEach(() => t.close());

function detail(id: string): DexCardDetail {
  return {
    id,
    localId: id,
    name: id,
    category: 'Pokemon',
    set: { id: 's1' },
    pricing: { tcgplayer: { normal: { marketPrice: 2 } } },
  };
}

/** Seeds `count` priceable cards in a new set and returns their ids in order. */
function seedManyCards(setId: string, count: number): string[] {
  const ids = Array.from({ length: count }, (_, i) => `${setId}-${String(i).padStart(4, '0')}`);
  seedCatalogue(
    t.raw,
    [{ id: setId, releaseDate: '2026-01-01' }],
    ids.map((id, i) => ({ id, setId, number: String(i), name: id, variants: ['normal'] })),
  );
  return ids;
}

describe('findStalePriceIds', () => {
  it('de-duplicates and keeps the given order', async () => {
    expect(await findStalePriceIds(t.db, ['s1-c', 's1-a', 's1-c', 's1-b'])).toEqual(['s1-c', 's1-a', 's1-b']);
  });

  it('skips prices fresher than 24h', async () => {
    t.raw.prepare('UPDATE cards SET price_checked_at = ? WHERE id = ?').run(Date.now(), 's1-b');
    expect(await findStalePriceIds(t.db, ['s1-a', 's1-b', 's1-c'])).toEqual(['s1-a', 's1-c']);
  });

  it('a stamp exactly 24h old is stale; one 1ms younger is fresh', async () => {
    const now = new Date('2026-12-15T12:00:00Z');
    const DAY = 24 * 60 * 60 * 1000;
    t.raw.prepare('UPDATE cards SET price_checked_at = ? WHERE id = ?').run(now.getTime() - DAY, 's1-a');
    t.raw.prepare('UPDATE cards SET price_checked_at = ? WHERE id = ?').run(now.getTime() - DAY + 1, 's1-b');
    expect(await findStalePriceIds(t.db, ['s1-a', 's1-b'], now)).toEqual(['s1-a']);
  });

  it('drops ids that are not in SQLite', async () => {
    expect(await findStalePriceIds(t.db, ['gone-1', 's1-a', 'gone-2'])).toEqual(['s1-a']);
  });

  it('reads freshness in chunks: over 500 ids are all considered, in order', async () => {
    const ids = seedManyCards('big', 1203);
    // A fresh card past the first read chunk must still be skipped.
    t.raw.prepare('UPDATE cards SET price_checked_at = ? WHERE id = ?').run(Date.now(), ids[700]);
    expect(await findStalePriceIds(t.db, ids)).toEqual(ids.filter((_, i) => i !== 700));
  });

  it('an empty id list is empty', async () => {
    expect(await findStalePriceIds(t.db, [])).toEqual([]);
  });
});

describe('refreshPriceBatch', () => {
  it('stores the batch prices and reports fetched and failed counts', async () => {
    const result = await refreshPriceBatch(t.db, ['s1-a', 's1-b', 's1-c'], async (ids) => ({
      details: ids.slice(0, 2).map(detail),
      failedIds: ids.slice(2),
    }));
    expect(result).toEqual({ fetched: 2, failed: 1 });
    const priced = (
      t.raw.prepare('SELECT DISTINCT card_id FROM card_prices ORDER BY card_id').all() as { card_id: string }[]
    ).map((r) => r.card_id);
    expect(priced).toEqual(['s1-a', 's1-b']);
    // Stored prices make the cards fresh.
    expect(await findStalePriceIds(t.db, ['s1-a', 's1-b', 's1-c'])).toEqual(['s1-c']);
  });
});
