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

  it('a batch under half failed does not count towards stopping', async () => {
    const letters = 'abcdefghijkl'.split('');
    seedCatalogue(
      t.raw,
      [{ id: 's2', releaseDate: '2026-01-01' }],
      letters.map((letter) => ({ id: `s2-${letter}`, setId: 's2', number: letter, name: letter, variants: ['normal'] })),
    );
    const ids = letters.map((letter) => `s2-${letter}`);
    let call = 0;
    const result = await refreshCardPrices(t.db, ids, {
      fetchDetails: async (batch) => {
        call++;
        // Batch 1 of 12: only one failure (under the 50% ratio).
        if (call === 1) return { details: batch.slice(1).map(detail), failedIds: batch.slice(0, 1) };
        return { details: batch.map(detail), failedIds: [] };
      },
      batchSize: 4,
    });
    expect(result.status).toBe('done');
    expect(result).toMatchObject({ total: 12, fetched: 11, failed: 1 });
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
});
