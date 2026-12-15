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

  it('no tcgplayer block clears the card prices and still stamps checked', async () => {
    insertPrice('normal', 1.0);
    await applyRestDetails(t.db, [detail()]);
    expect(priceRows()).toEqual([]);
    expect(checkedAt()).not.toBeNull();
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
});
