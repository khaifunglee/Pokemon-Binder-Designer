import { openTestDb, seedCatalogue, type TestDb } from './helpers/nodeSqliteDb';
import { refreshCardPrices } from '../priceService';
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

function okFetcher(calls: string[][]) {
  return async (ids: string[]): Promise<SettledDetails<DexCardDetail>> => {
    calls.push([...ids]);
    return { details: ids.map(detail), failedIds: [] };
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

const priceRowIds = () =>
  (t.raw.prepare('SELECT DISTINCT card_id FROM card_prices ORDER BY card_id').all() as { card_id: string }[]).map(
    (r) => r.card_id,
  );

describe('refreshCardPrices', () => {
  it('fetches only stale ids, deduped, in the given order, in batches', async () => {
    t.raw.prepare('UPDATE cards SET price_checked_at = ? WHERE id = ?').run(Date.now(), 's1-b');
    const calls: string[][] = [];
    const result = await refreshCardPrices(t.db, ['s1-a', 's1-b', 's1-a', 's1-c'], {
      fetchDetails: okFetcher(calls),
      batchSize: 1,
    });
    expect(calls).toEqual([['s1-a'], ['s1-c']]);
    expect(result).toEqual({ status: 'done', total: 2, fetched: 2, failed: 0 });
  });

  it('writes each batch before the next, and a cancel stops further batches', async () => {
    const calls: string[][] = [];
    let written = 0;
    const opts = {
      fetchDetails: okFetcher(calls),
      batchSize: 1,
      isCancelled: () => written >= 1,
      onBatchWritten: () => {
        written++;
      },
    };
    const first = await refreshCardPrices(t.db, ['s1-a', 's1-b'], opts);
    expect(first.status).toBe('cancelled');
    expect(calls).toEqual([['s1-a']]);
    expect(priceRowIds()).toEqual(['s1-a']);

    const second = await refreshCardPrices(t.db, ['s1-a', 's1-b'], {
      fetchDetails: okFetcher(calls),
      batchSize: 1,
    });
    expect(second.status).toBe('done');
    expect(calls).toEqual([['s1-a'], ['s1-b']]);
  });

  it('two all-failed batches in a row stop the run', async () => {
    const calls: string[][] = [];
    const result = await refreshCardPrices(t.db, ['s1-a', 's1-b', 's1-c'], {
      fetchDetails: async (ids) => {
        calls.push([...ids]);
        return { details: [], failedIds: ids };
      },
      batchSize: 1,
    });
    expect(result.status).toBe('stopped');
    expect(calls).toHaveLength(2);
    expect(result).toMatchObject({ total: 3, fetched: 0, failed: 2 });
  });

  it('two half-failed batches in a row stop the run', async () => {
    seedCatalogue(t.raw, [], [{ id: 's1-d', setId: 's1', number: 'd', name: 'Card d', variants: ['normal'] }]);
    const calls: string[][] = [];
    const result = await refreshCardPrices(t.db, ['s1-a', 's1-b', 's1-c', 's1-d'], {
      fetchDetails: async (ids) => {
        calls.push([...ids]);
        return { details: ids.slice(0, 1).map(detail), failedIds: ids.slice(1) };
      },
      batchSize: 2,
    });
    expect(result.status).toBe('stopped');
    expect(calls).toHaveLength(2);
  });

  it('a batch under half failed resets the streak between two half-failed batches', async () => {
    const ids = seedManyCards('s2', 48);
    let call = 0;
    const result = await refreshCardPrices(t.db, ids, {
      fetchDetails: async (batch) => {
        call++;
        // Batches 1 and 3: 6 of 12 failed (at the ratio). Batch 2: 1 of 12 failed (under it).
        // Batch 4 is clean so the run ends 'done' (a failed final batch would report 'stopped').
        const failCount = call === 4 ? 0 : call === 2 ? 1 : 6;
        return { details: batch.slice(failCount).map(detail), failedIds: batch.slice(0, failCount) };
      },
      batchSize: 12,
    });
    expect(call).toBe(4);
    expect(result).toEqual({ status: 'done', total: 48, fetched: 35, failed: 13 });
  });

  it('defaults to batches of 12', async () => {
    const letters = 'abcdefghijklm'.split('');
    seedCatalogue(
      t.raw,
      [{ id: 's3', releaseDate: '2026-01-01' }],
      letters.map((letter) => ({ id: `s3-${letter}`, setId: 's3', number: letter, name: letter, variants: ['normal'] })),
    );
    const calls: string[][] = [];
    await refreshCardPrices(
      t.db,
      letters.map((letter) => `s3-${letter}`),
      { fetchDetails: okFetcher(calls) },
    );
    expect(calls.map((c) => c.length)).toEqual([12, 1]);
  });

  it('a card the old top-up stamped is now treated as checked', async () => {
    t.raw.prepare('UPDATE cards SET price_checked_at = ? WHERE id = ?').run(Date.now(), 's1-a');
    const calls: string[][] = [];
    const result = await refreshCardPrices(t.db, ['s1-a'], { fetchDetails: okFetcher(calls) });
    expect(calls).toEqual([]);
    expect(result).toEqual({ status: 'done', total: 0, fetched: 0, failed: 0 });
  });

  it('a stamp exactly 24h old is stale; one 1ms younger is fresh', async () => {
    const now = new Date('2026-12-15T12:00:00Z');
    const DAY = 24 * 60 * 60 * 1000;
    t.raw.prepare('UPDATE cards SET price_checked_at = ? WHERE id = ?').run(now.getTime() - DAY, 's1-a');
    t.raw.prepare('UPDATE cards SET price_checked_at = ? WHERE id = ?').run(now.getTime() - DAY + 1, 's1-b');
    const calls: string[][] = [];
    const result = await refreshCardPrices(t.db, ['s1-a', 's1-b'], {
      fetchDetails: okFetcher(calls),
      now: () => now,
    });
    expect(calls).toEqual([['s1-a']]);
    expect(result.total).toBe(1);
  });

  it('drops ids that are not in SQLite from the request and the total', async () => {
    const calls: string[][] = [];
    const result = await refreshCardPrices(t.db, ['gone-1', 's1-a', 'gone-2'], { fetchDetails: okFetcher(calls) });
    expect(calls).toEqual([['s1-a']]);
    expect(result).toEqual({ status: 'done', total: 1, fetched: 1, failed: 0 });
  });

  it('reads freshness in chunks: over 500 ids are all considered, in order', async () => {
    const ids = seedManyCards('big', 1203);
    // A fresh card past the first read chunk must still be skipped.
    t.raw.prepare('UPDATE cards SET price_checked_at = ? WHERE id = ?').run(Date.now(), ids[700]);
    const calls: string[][] = [];
    const result = await refreshCardPrices(t.db, ids, { fetchDetails: okFetcher(calls), batchSize: 100 });
    const requested = calls.flat();
    expect(requested).toEqual(ids.filter((_, i) => i !== 700));
    expect(result).toEqual({ status: 'done', total: 1202, fetched: 1202, failed: 0 });
  });

  it('an all-failed final batch reports stopped even though the streak did not trip', async () => {
    let call = 0;
    const result = await refreshCardPrices(t.db, ['s1-a', 's1-b'], {
      fetchDetails: async (batch) => {
        call++;
        return call === 2 ? { details: [], failedIds: batch } : { details: batch.map(detail), failedIds: [] };
      },
      batchSize: 1,
    });
    expect(result).toEqual({ status: 'stopped', total: 2, fetched: 1, failed: 1 });
  });

  it('an empty id list makes no request', async () => {
    const calls: string[][] = [];
    const result = await refreshCardPrices(t.db, [], { fetchDetails: okFetcher(calls) });
    expect(calls).toEqual([]);
    expect(result).toEqual({ status: 'done', total: 0, fetched: 0, failed: 0 });
  });

  it('an offline run with a single batch reports stopped', async () => {
    const result = await refreshCardPrices(t.db, ['s1-a', 's1-b', 's1-c'], {
      fetchDetails: async (ids) => ({ details: [], failedIds: ids }),
    });
    expect(result).toEqual({ status: 'stopped', total: 3, fetched: 0, failed: 3 });
  });

  describe('last-batch failure', () => {
    // Own set so the batches are real-sized; the failed ids are whatever the test picks.
    const bigIds = Array.from({ length: 24 }, (_, i) => `s2-${i}`);
    beforeEach(() => {
      seedCatalogue(
        t.raw,
        [{ id: 's2', releaseDate: '2026-01-01' }],
        bigIds.map((id, i) => ({ id, setId: 's2', number: String(i), name: id, variants: ['normal'] })),
      );
    });

    it('earlier batches ok and the last batch half failed reports stopped', async () => {
      const failing = new Set(['s2-12', 's2-13', 's2-14', 's2-15', 's2-16', 's2-17']);
      const result = await refreshCardPrices(t.db, bigIds, {
        fetchDetails: async (ids) => ({
          details: ids.filter((id) => !failing.has(id)).map(detail),
          failedIds: ids.filter((id) => failing.has(id)),
        }),
      });
      expect(result.status).toBe('stopped');
      expect(result.fetched).toBe(18);
      expect(result.failed).toBe(6);
    });

    it('a last batch with 1 of 12 failed still reports done', async () => {
      const result = await refreshCardPrices(t.db, bigIds, {
        fetchDetails: async (ids) => ({
          details: ids.filter((id) => id !== 's2-23').map(detail),
          failedIds: ids.filter((id) => id === 's2-23'),
        }),
      });
      expect(result.status).toBe('done');
      expect(result.failed).toBe(1);
    });
  });
});
