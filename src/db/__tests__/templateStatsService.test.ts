import { openTestDb, own, seedCatalogue, type TestDb } from './helpers/nodeSqliteDb';
import { clearCatalogueCache, createTemplateBinder } from '../templateService';
import { loadTemplateStats } from '../templateStatsService';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `uuid-${++n}` };
});

let t: TestDb;
beforeEach(() => {
  clearCatalogueCache();
  t = openTestDb();
});
afterEach(() => t.close());

function price(cardId: string, variant: string, usd: number, fetchedAt = 1000): void {
  t.raw
    .prepare('INSERT INTO card_prices (card_id, variant, market_usd, fetched_at) VALUES (?, ?, ?, ?)')
    .run(cardId, variant, usd, fetchedAt);
}

function markChecked(cardId: string, at = 1000): void {
  t.raw.prepare('UPDATE cards SET price_checked_at = ? WHERE id = ?').run(at, cardId);
}

const setCards = [
  { id: 's1-001', setId: 's1', number: '001', name: 'A', variants: ['normal'] },
  { id: 's1-002', setId: 's1', number: '002', name: 'B', variants: ['normal'] },
  { id: 's1-003', setId: 's1', number: '003', name: 'C', variants: ['normal'] },
];

describe('loadTemplateStats', () => {
  it('set binder: cost of missing cards from stored prices, owned card excluded', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], setCards);
    const id = await createTemplateBinder(t.db, {
      name: 'Set',
      layout: '3x3',
      scope: { type: 'set', setId: 's1', mode: 'complete' },
    });
    own(t.raw, 's1-001', 'normal');
    price('s1-001', 'normal', 9);
    price('s1-002', 'normal', 1.5);
    price('s1-003', 'normal', 2.25);
    markChecked('s1-002');
    markChecked('s1-003');

    const data = await loadTemplateStats(t.db, id);
    expect(data.binderName).toBe('Set');
    expect(data.scopeType).toBe('set');
    expect(data.stats.ownedPockets).toBe(1);
    expect(data.stats.missing).toHaveLength(2);
    expect(data.stats.costUsd).toBeCloseTo(3.75);
    expect(data.stats.pricedMissing).toBe(2);
    expect(data.cardInfo.get('s1-002')).toEqual({ name: 'B', number: '002', setName: 's1' });
    expect(data.cardInfo.has('s1-001')).toBe(false);
  });

  it('pokedex binder: starred pocket priced, unstarred pocket is noChase', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [
      { id: 's1-001', setId: 's1', number: '001', name: 'Bulbasaur', dexIds: [1], variants: ['normal'] },
      { id: 's1-002', setId: 's1', number: '002', name: 'Ivysaur', dexIds: [2], variants: ['normal'] },
    ]);
    const id = await createTemplateBinder(t.db, {
      name: 'Dex',
      layout: '3x3',
      scope: { type: 'pokedex', from: 1, to: 2 },
    });
    const [first] = t.raw
      .prepare('SELECT s.id FROM slots s JOIN pages p ON s.page_id = p.id WHERE p.binder_id = ? ORDER BY p.page_index, s.slot_index')
      .all(id) as { id: string }[];
    t.raw.prepare('UPDATE slots SET card_id = ? WHERE id = ?').run('s1-001', first.id);
    price('s1-001', 'normal', 4);
    markChecked('s1-001');

    const data = await loadTemplateStats(t.db, id);
    const [priced, unstarred] = data.stats.missing;
    expect(priced.priceUsd).toBe(4);
    expect(unstarred.unpricedReason).toBe('noChase');
    expect(data.stats.costUsd).toBe(4);
    expect(data.speciesNameByDex.get(1)).toBe('Bulbasaur');
  });

  it('syncs pockets first: a variant added to the catalogue appears as a missing master pocket', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], setCards);
    const id = await createTemplateBinder(t.db, {
      name: 'Master',
      layout: '3x3',
      scope: { type: 'set', setId: 's1', mode: 'master' },
    });
    expect((await loadTemplateStats(t.db, id)).stats.countedPockets).toBe(3);

    t.raw.prepare('UPDATE cards SET variants = ? WHERE id = ?').run(JSON.stringify(['normal', 'holo']), 's1-002');
    const data = await loadTemplateStats(t.db, id);
    expect(data.stats.countedPockets).toBe(4);
    expect(data.stats.missing.some((m) => m.priceVariant === 'holo')).toBe(true);
  });

  it("priceTargets lists the missing cards' ids in binder order", async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], setCards);
    const id = await createTemplateBinder(t.db, {
      name: 'Set',
      layout: '3x3',
      scope: { type: 'set', setId: 's1', mode: 'complete' },
    });
    own(t.raw, 's1-002', 'normal');
    expect((await loadTemplateStats(t.db, id)).priceTargets).toEqual(['s1-001', 's1-003']);
  });
});
