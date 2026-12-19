import { loadOwnedList } from '../statsService';
import { fillSlot, openTestDb, own, seedBinder, seedCatalogue, type TestDb } from './helpers/nodeSqliteDb';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `uuid-${++n}` };
});

let t: TestDb;
beforeEach(() => {
  t = openTestDb();
});
afterEach(() => t.close());

describe('loadOwnedList', () => {
  function seedOwnedBinder(): void {
    seedCatalogue(
      t.raw,
      [{ id: 'sv1', releaseDate: '2023-03-31' }],
      [
        { id: 'sv1-1', setId: 'sv1', number: '1', name: 'Alpha', variants: ['normal', 'reverse'] },
        { id: 'sv1-2', setId: 'sv1', number: '2', name: 'Beta', variants: ['normal'] },
      ],
    );
    seedBinder(t.raw, 'b1', 1, false);
    fillSlot(t.raw, 'b1-p0-s0', 'sv1-1', 'normal');
    fillSlot(t.raw, 'b1-p0-s1', 'sv1-1', 'reverse');
  }

  it('returns one row per filled pocket', async () => {
    seedOwnedBinder();

    const { rows } = await loadOwnedList(t.db, 'b1');

    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.slotId).sort()).toEqual(['b1-p0-s0', 'b1-p0-s1']);
    expect(rows[0]).toMatchObject({
      cardId: 'sv1-1',
      name: 'Alpha',
      number: '1',
      setId: 'sv1',
      setName: 'sv1',
      releaseDate: '2023-03-31',
    });
  });

  it('makes no network request', async () => {
    seedOwnedBinder();
    const originalFetch = global.fetch;
    const fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    try {
      await loadOwnedList(t.db, 'b1');
    } finally {
      global.fetch = originalFetch;
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns an empty list for a binder with only empty pockets', async () => {
    seedBinder(t.raw, 'empty', 2, false);
    expect(await loadOwnedList(t.db, 'empty')).toEqual({ rows: [], priceTargets: [] });
  });

  it('lists only the asked binder, and an undated set keeps an empty release date', async () => {
    seedCatalogue(
      t.raw,
      [{ id: 'nodate', releaseDate: '' }],
      [{ id: 'nodate-1', setId: 'nodate', number: '1', name: 'Gamma', variants: ['normal'] }],
    );
    seedBinder(t.raw, 'b1', 1, false);
    seedBinder(t.raw, 'b2', 1, false);
    fillSlot(t.raw, 'b1-p0-s4', 'nodate-1', 'normal');
    fillSlot(t.raw, 'b2-p0-s0', 'nodate-1', 'normal');

    const { rows } = await loadOwnedList(t.db, 'b1');
    expect(rows).toEqual([
      {
        slotId: 'b1-p0-s4',
        cardId: 'nodate-1',
        variant: 'normal',
        name: 'Gamma',
        number: '1',
        setId: 'nodate',
        setName: 'nodate',
        releaseDate: '',
        dexNumber: null,
        priceUsd: null,
        priceFetchedAt: null,
      },
    ]);
  });

  it('lists the same card twice when it fills two pockets', async () => {
    seedOwnedBinder();
    fillSlot(t.raw, 'b1-p0-s2', 'sv1-1', 'normal');
    const { rows } = await loadOwnedList(t.db, 'b1');
    expect(rows.filter((r) => r.cardId === 'sv1-1' && r.variant === 'normal')).toHaveLength(2);
  });

  describe('stored prices', () => {
    function price(cardId: string, variant: string, usd: number, fetchedAt: number): void {
      t.raw
        .prepare('INSERT INTO card_prices (card_id, variant, market_usd, fetched_at) VALUES (?, ?, ?, ?)')
        .run(cardId, variant, usd, fetchedAt);
    }
    const bySlot = (rows: { slotId: string }[], id: string) => rows.find((r) => r.slotId === id);

    it('prices each pocket by its placed variant', async () => {
      seedOwnedBinder();
      price('sv1-1', 'normal', 1, 1000);
      price('sv1-1', 'reverse', 4, 2000);
      const { rows } = await loadOwnedList(t.db, 'b1');
      expect(bySlot(rows, 'b1-p0-s0')).toMatchObject({ priceUsd: 1, priceFetchedAt: new Date(1000) });
      expect(bySlot(rows, 'b1-p0-s1')).toMatchObject({ priceUsd: 4, priceFetchedAt: new Date(2000) });
    });

    it('a variant with no stored price is unpriced', async () => {
      seedOwnedBinder();
      fillSlot(t.raw, 'b1-p0-s2', 'sv1-2', 'normal');
      price('sv1-2', 'holofoil', 9, 1000);
      const { rows } = await loadOwnedList(t.db, 'b1');
      expect(bySlot(rows, 'b1-p0-s2')).toMatchObject({ priceUsd: null, priceFetchedAt: null });
    });

    it('a null slot variant is priced as normal', async () => {
      seedOwnedBinder();
      fillSlot(t.raw, 'b1-p0-s2', 'sv1-2', null);
      price('sv1-2', 'normal', 3, 1000);
      const { rows } = await loadOwnedList(t.db, 'b1');
      expect(bySlot(rows, 'b1-p0-s2')).toMatchObject({ variant: 'normal', priceUsd: 3 });
    });

    it('stacked variants owned elsewhere are not added', async () => {
      seedOwnedBinder();
      fillSlot(t.raw, 'b1-p0-s1', null, null);
      price('sv1-1', 'normal', 1, 1000);
      price('sv1-1', 'reverse', 4, 1000);
      own(t.raw, 'sv1-1', 'normal');
      own(t.raw, 'sv1-1', 'reverse');
      const { rows } = await loadOwnedList(t.db, 'b1');
      expect(rows).toHaveLength(1);
      expect(rows[0].priceUsd).toBe(1);
    });

    it('priceTargets are the unique card ids', async () => {
      seedOwnedBinder();
      fillSlot(t.raw, 'b1-p0-s2', 'sv1-1', 'normal');
      const { priceTargets } = await loadOwnedList(t.db, 'b1');
      expect(priceTargets).toEqual(['sv1-1']);
    });

    it('reads the lowest Pokedex number of a card', async () => {
      seedOwnedBinder();
      t.raw.prepare('UPDATE cards SET national_pokedex_numbers = ? WHERE id = ?').run('[133,25]', 'sv1-1');
      const { rows } = await loadOwnedList(t.db, 'b1');
      expect(rows[0].dexNumber).toBe(25);
    });
  });
});
