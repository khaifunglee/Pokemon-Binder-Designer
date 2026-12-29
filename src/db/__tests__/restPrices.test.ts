import { openTestDb, seedCatalogue, type TestDb } from './helpers/nodeSqliteDb';
import { applyRestDetails } from '../ingest';
import type { DexCardDetail } from '../../lib/tcgdex/types';

let t: TestDb;
beforeEach(() => {
  t = openTestDb();
  seedCatalogue(
    t.raw,
    [{ id: 's1', releaseDate: '2026-01-01' }],
    [{ id: 's1-001', setId: 's1', number: '001', name: 'Card 1', variants: ['normal'] }],
  );
});
afterEach(() => t.close());

function detail(pricing?: DexCardDetail['pricing'], id = 's1-001'): DexCardDetail {
  return { id, localId: '001', name: 'Card 1', category: 'Pokemon', set: { id: 's1' }, pricing };
}

const priceRows = () =>
  t.raw
    .prepare('SELECT card_id, variant, market_usd FROM card_prices ORDER BY variant')
    .all() as { card_id: string; variant: string; market_usd: number }[];
const checkedAt = () =>
  (t.raw.prepare('SELECT price_checked_at AS p FROM cards WHERE id = ?').get('s1-001') as {
    p: number | null;
  }).p;
const insertPrice = (variant: string, usd: number) =>
  t.raw
    .prepare('INSERT INTO card_prices (card_id, variant, market_usd, fetched_at) VALUES (?, ?, ?, 1)')
    .run('s1-001', variant, usd);

describe('applyRestDetails prices', () => {
  it('stores prices and stamps price_checked_at', async () => {
    await applyRestDetails(t.db, [detail({ tcgplayer: { normal: { marketPrice: 1.5 } } })]);
    expect(priceRows()).toEqual([{ card_id: 's1-001', variant: 'normal', market_usd: 1.5 }]);
    expect(checkedAt()).not.toBeNull();
  });

  it('replaces rows: a vanished variant loses its row', async () => {
    insertPrice('normal', 1.0);
    insertPrice('reverse', 2.0);
    await applyRestDetails(t.db, [detail({ tcgplayer: { normal: { marketPrice: 3.0 } } })]);
    expect(priceRows()).toEqual([{ card_id: 's1-001', variant: 'normal', market_usd: 3.0 }]);
  });

  it.each([
    ['absent', undefined],
    ['null', { tcgplayer: null as unknown as undefined }],
  ])('a %s tcgplayer block keeps the stored prices and their age, and stamps checked', async (_case, pricing) => {
    await applyRestDetails(t.db, [detail({ tcgplayer: { 'reverse-holofoil': { marketPrice: 2.0 } } })]);
    t.raw.exec('UPDATE card_prices SET fetched_at = 1; UPDATE cards SET price_checked_at = 1');

    await applyRestDetails(t.db, [detail(pricing)]);

    expect(priceRows()).toEqual([{ card_id: 's1-001', variant: 'reverseHolofoil', market_usd: 2.0 }]);
    expect(t.raw.prepare('SELECT fetched_at AS at FROM card_prices').get()).toMatchObject({ at: 1 });
    expect(checkedAt()).toBeGreaterThan(1);
    const card = t.raw.prepare('SELECT price_variants AS p, variants AS v FROM cards').get() as {
      p: string;
      v: string;
    };
    expect(JSON.parse(card.p)).toEqual(['reverseHolofoil']);
    expect(JSON.parse(card.v)).toContain('reverseHolofoil');
  });

  it('a card that never had prices is stored as unpriced when there is no tcgplayer block', async () => {
    await applyRestDetails(t.db, [detail()]);
    expect(priceRows()).toEqual([]);
    expect(checkedAt()).not.toBeNull();
    expect(t.raw.prepare('SELECT price_variants AS p FROM cards').get()).toMatchObject({ p: '[]' });
  });

  it('all-null price entries store nothing but stamp checked', async () => {
    await applyRestDetails(t.db, [
      detail({ tcgplayer: { normal: { marketPrice: null, midPrice: null, lowPrice: null } } }),
    ]);
    expect(priceRows()).toEqual([]);
    expect(checkedAt()).not.toBeNull();
  });

  it('tolerates aliased price keys: holo and holofoil store one holofoil row, last wins', async () => {
    await applyRestDetails(t.db, [
      detail({ tcgplayer: { holo: { marketPrice: 1.0 }, holofoil: { marketPrice: 2.0 } } }),
    ]);
    expect(priceRows()).toEqual([{ card_id: 's1-001', variant: 'holofoil', market_usd: 2.0 }]);
  });

  it('skips cards not in SQLite', async () => {
    await expect(
      applyRestDetails(t.db, [detail({ tcgplayer: { normal: { marketPrice: 1 } } }, 'zz-999')]),
    ).resolves.toBeUndefined();
    expect(priceRows()).toEqual([]);
  });

  it('aliased keys where one value is invalid keep the valid one, in either order', async () => {
    await applyRestDetails(t.db, [
      detail({ tcgplayer: { holo: { marketPrice: 4.0 }, holofoil: { marketPrice: 'n/a' as unknown as number } } }),
    ]);
    expect(priceRows()).toEqual([{ card_id: 's1-001', variant: 'holofoil', market_usd: 4.0 }]);

    await applyRestDetails(t.db, [
      detail({ tcgplayer: { holofoil: { marketPrice: 5.0 }, holo: { marketPrice: null, midPrice: null } } }),
    ]);
    expect(priceRows()).toEqual([{ card_id: 's1-001', variant: 'holofoil', market_usd: 5.0 }]);
  });

  it('a block with only unit and updated keys clears prices and stamps checked', async () => {
    insertPrice('normal', 1.0);
    await applyRestDetails(t.db, [
      detail({ tcgplayer: { unit: 'USD', updated: '2026-12-15' } }),
    ]);
    expect(priceRows()).toEqual([]);
    expect(checkedAt()).not.toBeNull();
    const row = t.raw.prepare('SELECT price_variants AS v FROM cards WHERE id = ?').get('s1-001') as { v: string };
    expect(JSON.parse(row.v)).toEqual([]);
  });

  it('replaces only the cards in the batch; other cards keep their rows', async () => {
    seedCatalogue(t.raw, [], [{ id: 's1-002', setId: 's1', number: '002', name: 'Card 2', variants: ['normal'] }]);
    t.raw
      .prepare('INSERT INTO card_prices (card_id, variant, market_usd, fetched_at) VALUES (?, ?, ?, 1)')
      .run('s1-002', 'normal', 7);
    await applyRestDetails(t.db, [detail()]);
    expect(priceRows()).toEqual([{ card_id: 's1-002', variant: 'normal', market_usd: 7 }]);
  });

  it('stamps fetched_at on new rows with the write time', async () => {
    const before = Date.now();
    await applyRestDetails(t.db, [detail({ tcgplayer: { normal: { marketPrice: 1 } } })]);
    const row = t.raw.prepare('SELECT fetched_at AS f FROM card_prices').get() as { f: number };
    expect(row.f).toBeGreaterThanOrEqual(before);
    expect(row.f).toBeLessThanOrEqual(Date.now());
  });

  it('the same card twice in one batch ends with the later response only', async () => {
    await applyRestDetails(t.db, [
      detail({ tcgplayer: { normal: { marketPrice: 1 }, reverse: { marketPrice: 2 } } }),
      detail({ tcgplayer: { normal: { marketPrice: 3 } } }),
    ]);
    expect(priceRows()).toEqual([{ card_id: 's1-001', variant: 'normal', market_usd: 3 }]);
  });
});

