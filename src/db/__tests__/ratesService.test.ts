import { MAX_TCGDEX_RESPONSE_BYTES } from '../../lib/tcgdex/api';
import { openTestDb, type TestDb } from './helpers/nodeSqliteDb';
import { refreshRates } from '../ratesService';
import { exchangeRates } from '../schema';

let t: TestDb;
const realFetch = global.fetch;

beforeEach(() => {
  t = openTestDb();
});
afterEach(() => {
  global.fetch = realFetch;
  t.close();
});

function mockFetchJson(body: unknown) {
  global.fetch = jest.fn(async () => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify(body),
  })) as unknown as typeof fetch;
}

describe('refreshRates', () => {
  it('invalid response writes nothing and throws', async () => {
    await t.db
      .insert(exchangeRates)
      .values({ currency: 'EUR', ratePerUsd: 0.5, fetchedAt: new Date(0) });
    mockFetchJson({ rates: { EUR: 0.9, GBP: -2 } });

    await expect(refreshRates(t.db)).rejects.toThrow('rates response invalid');

    const rows = await t.db.select().from(exchangeRates);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ currency: 'EUR', ratePerUsd: 0.5 });
  });

  it('valid response writes USD=1 plus the rates', async () => {
    mockFetchJson({ rates: { EUR: 0.9, GBP: 0.8 } });

    expect(await refreshRates(t.db)).toBe(true);

    const rows = await t.db.select().from(exchangeRates);
    const byCurrency = Object.fromEntries(rows.map((r) => [r.currency, r.ratePerUsd]));
    expect(byCurrency).toEqual({ USD: 1, EUR: 0.9, GBP: 0.8 });
  });

  it('a real-shaped response with amount, base and date fields is accepted and overwrites old rates', async () => {
    await t.db.insert(exchangeRates).values({ currency: 'EUR', ratePerUsd: 0.5, fetchedAt: new Date(0) });
    mockFetchJson({ amount: 1.0, base: 'USD', date: '2026-12-15', rates: { EUR: 0.95 } });

    expect(await refreshRates(t.db)).toBe(true);

    const rows = await t.db.select().from(exchangeRates);
    const eur = rows.find((r) => r.currency === 'EUR');
    expect(eur?.ratePerUsd).toBe(0.95);
    expect(eur?.fetchedAt.getTime()).toBeGreaterThan(0);
  });

  it('fresh cached rates make no request', async () => {
    await t.db.insert(exchangeRates).values({ currency: 'EUR', ratePerUsd: 0.9, fetchedAt: new Date() });
    const fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;

    expect(await refreshRates(t.db)).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a non-ok response throws and writes nothing', async () => {
    global.fetch = jest.fn(async () => ({ ok: false, status: 503, json: async () => ({}) })) as unknown as typeof fetch;

    await expect(refreshRates(t.db)).rejects.toThrow('rates fetch failed: 503');
    expect(await t.db.select().from(exchangeRates)).toEqual([]);
  });

  it('gives up on a request that never answers', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn(
      (_url: string, init?: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    ) as unknown as typeof fetch;
    try {
      const refused = expect(refreshRates(t.db)).rejects.toThrow('aborted');
      await jest.advanceTimersByTimeAsync(15_000);
      await refused;
    } finally {
      jest.useRealTimers();
    }
  });

  it('refuses an oversized response and writes nothing', async () => {
    mockFetchJson({ rates: { EUR: 0.9 }, padding: 'x'.repeat(MAX_TCGDEX_RESPONSE_BYTES) });

    await expect(refreshRates(t.db)).rejects.toThrow('too large');

    expect(await t.db.select().from(exchangeRates)).toEqual([]);
  });
});
