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
    expect(data.cardInfo.get('s1-002')).toEqual({
      name: 'B',
      number: '002',
      setName: 's1',
      setId: 's1',
      releaseDate: '2026-01-01',
      dexNumber: null,
    });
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

  it('artist binder with over 500 missing cards reads prices, stamps and names across every chunk', async () => {
    const setIds = ['a1', 'a2', 'a3'];
    const artistCards = Array.from({ length: 1100 }, (_, i) => {
      const setId = setIds[Math.floor(i / 400)];
      return {
        id: `${setId}-${String(i).padStart(4, '0')}`,
        setId,
        number: String(i),
        name: `Card ${i}`,
        illustrator: 'Big Artist',
        variants: ['normal'],
      };
    });
    seedCatalogue(
      t.raw,
      setIds.map((setId, i) => ({ id: setId, releaseDate: `202${i}-01-01` })),
      artistCards,
    );
    const id = await createTemplateBinder(t.db, {
      name: 'Artist',
      layout: '4x4',
      scope: { type: 'artist', artist: 'Big Artist', extras: [] },
    });
    const [first, middle, late, owned] = [artistCards[0], artistCards[600], artistCards[1050], artistCards[3]];
    own(t.raw, owned.id, 'normal');
    price(first.id, 'normal', 1, 3000);
    price(middle.id, 'normal', 2, 1000);
    price(late.id, 'normal', 4, 2000);
    markChecked(first.id);
    markChecked(middle.id);
    markChecked(late.id);
    markChecked(artistCards[900].id);

    const data = await loadTemplateStats(t.db, id);
    expect(data.stats.countedPockets).toBe(1100);
    expect(data.stats.missing).toHaveLength(1099);
    expect(data.stats.costUsd).toBe(7);
    expect(data.stats.pricedMissing).toBe(3);
    expect(data.stats.oldestPriceAt).toEqual(new Date(1000));
    expect(data.cardInfo.size).toBe(1099);
    expect(data.cardInfo.get(late.id)).toEqual({
      name: 'Card 1050',
      number: '1050',
      setName: 'a3',
      setId: 'a3',
      releaseDate: '2022-01-01',
      dexNumber: null,
    });
    const byCard = new Map(data.stats.missing.map((m) => [m.priceCardId, m]));
    expect(byCard.get(artistCards[900].id)?.unpricedReason).toBe('noPrice');
    expect(byCard.get(artistCards[1099].id)?.unpricedReason).toBe('notLoaded');
    expect(data.priceTargets).toHaveLength(1099);
    expect(data.priceTargets).not.toContain(owned.id);
  });

  it('a master pocket whose variant left the catalogue is out of scope: not counted, costed or targeted', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [
      { id: 's1-001', setId: 's1', number: '001', name: 'A', variants: ['normal', 'reverseHolofoil'] },
      { id: 's1-002', setId: 's1', number: '002', name: 'B', variants: ['normal'] },
    ]);
    const id = await createTemplateBinder(t.db, {
      name: 'Master',
      layout: '3x3',
      scope: { type: 'set', setId: 's1', mode: 'master' },
    });
    expect((await loadTemplateStats(t.db, id)).stats.countedPockets).toBe(3);

    t.raw.prepare('UPDATE cards SET variants = ? WHERE id = ?').run(JSON.stringify(['normal']), 's1-001');
    price('s1-001', 'reverseHolofoil', 50);
    price('s1-001', 'normal', 1);
    markChecked('s1-001');
    const data = await loadTemplateStats(t.db, id);
    expect(data.stats.countedPockets).toBe(2);
    expect(data.stats.missing.map((m) => m.priceVariant)).not.toContain('reverseHolofoil');
    expect(data.stats.costUsd).toBe(1);
  });

  it('pokedex pocket whose starred chase card is owned is complete and not targeted', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [
      { id: 's1-001', setId: 's1', number: '001', name: 'Bulbasaur', dexIds: [1], variants: ['normal'] },
      { id: 's1-050', setId: 's1', number: '050', name: 'Bulbasaur', dexIds: [1], variants: ['normal'] },
    ]);
    const id = await createTemplateBinder(t.db, { name: 'Dex', layout: '3x3', scope: { type: 'pokedex', from: 1, to: 1 } });
    const [first] = t.raw
      .prepare('SELECT s.id FROM slots s JOIN pages p ON s.page_id = p.id WHERE p.binder_id = ? ORDER BY p.page_index, s.slot_index')
      .all(id) as { id: string }[];
    t.raw.prepare('UPDATE slots SET card_id = ? WHERE id = ?').run('s1-050', first.id);
    own(t.raw, 's1-050', 'normal');
    price('s1-050', 'normal', 30);
    markChecked('s1-050');

    const data = await loadTemplateStats(t.db, id);
    expect(data.stats).toMatchObject({ countedPockets: 1, ownedPockets: 1, missing: [], costUsd: 0 });
    expect(data.priceTargets).toEqual([]);
  });

  it('pokedex pocket owned through a non-chase print is complete and its chase card is not targeted', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [
      { id: 's1-001', setId: 's1', number: '001', name: 'Bulbasaur', dexIds: [1], variants: ['normal'] },
      { id: 's1-050', setId: 's1', number: '050', name: 'Bulbasaur', dexIds: [1], variants: ['normal'] },
    ]);
    const id = await createTemplateBinder(t.db, { name: 'Dex', layout: '3x3', scope: { type: 'pokedex', from: 1, to: 1 } });
    const [first] = t.raw
      .prepare('SELECT s.id FROM slots s JOIN pages p ON s.page_id = p.id WHERE p.binder_id = ? ORDER BY p.page_index, s.slot_index')
      .all(id) as { id: string }[];
    t.raw.prepare('UPDATE slots SET card_id = ? WHERE id = ?').run('s1-050', first.id);
    own(t.raw, 's1-001', 'normal');

    const data = await loadTemplateStats(t.db, id);
    expect(data.stats.ownedPockets).toBe(1);
    expect(data.priceTargets).toEqual([]);
  });
});

