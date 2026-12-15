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
    json: async () => body,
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
});
