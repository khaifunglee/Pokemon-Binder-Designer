import {
  binderPockets,
  openTestDb,
  own,
  seedCatalogue,
  type SeedCatalogueCard,
  type TestDb,
} from './helpers/nodeSqliteDb';
import {
  createTemplateBinder,
  getTemplateState,
  listArtists,
  loadScopeCatalogue,
  syncTemplatePockets,
  clearSpeciesCache,
} from '../templateService';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `uuid-${++n}` };
});

let t: TestDb;
beforeEach(() => {
  clearSpeciesCache();
  t = openTestDb();
});
afterEach(() => t.close());

function setCards(count: number, variants: string[] = ['normal']): SeedCatalogueCard[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `s1-${String(i + 1).padStart(3, '0')}`,
    setId: 's1',
    number: String(i + 1).padStart(3, '0'),
    name: `Card ${i + 1}`,
    variants,
  }));
}

const pageCount = (binderId: string) =>
  Number((t.raw.prepare('SELECT count(*) AS n FROM pages WHERE binder_id = ?').get(binderId) as { n: number }).n);
const binderCount = () => Number((t.raw.prepare('SELECT count(*) AS n FROM binders').get() as { n: number }).n);

describe('createTemplateBinder', () => {
  it('lays a complete set out in pocket order with trailing unkeyed slots', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], setCards(10));
    const id = await createTemplateBinder(t.db, {
      name: 'Set',
      layout: '3x3',
      scope: { type: 'set', setId: 's1', mode: 'complete' },
    });
    expect(pageCount(id)).toBe(2);
    const pockets = binderPockets(t.raw, id);
    expect(pockets).toHaveLength(18);
    expect(pockets.slice(0, 10).map((p) => p.card_id)).toEqual(setCards(10).map((c) => c.id));
    expect(pockets.slice(0, 10).every((p) => p.variant === null)).toBe(true);
    expect(pockets.slice(10).every((p) => p.card_id === null)).toBe(true);
    const row = t.raw.prepare('SELECT kind, sort_strategy, template_scope FROM binders WHERE id = ?').get(id) as {
      kind: string;
      sort_strategy: string;
      template_scope: string;
    };
    expect(row.kind).toBe('template');
    expect(row.sort_strategy).toBe('custom');
    expect(JSON.parse(row.template_scope)).toEqual({ type: 'set', setId: 's1', mode: 'complete' });
  });

  it('makes one master pocket per variant', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [
      ...setCards(2, ['normal', 'holofoil']),
      { id: 's1-003', setId: 's1', number: '003', name: 'C3', variants: [] },
    ]);
    const id = await createTemplateBinder(t.db, {
      name: 'M',
      layout: '3x3',
      scope: { type: 'set', setId: 's1', mode: 'master' },
    });
    const keyed = binderPockets(t.raw, id).filter((p) => p.card_id !== null);
    expect(keyed.map((p) => `${p.card_id}:${p.variant}`)).toEqual([
      's1-001:normal',
      's1-001:holofoil',
      's1-002:normal',
      's1-002:holofoil',
      's1-003:null',
    ]);
  });

  it('writes dex pockets with dex_number and no card', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [
      { id: 's1-001', setId: 's1', number: '001', name: 'Bulbasaur', dexIds: [1], variants: ['normal'] },
      { id: 's1-002', setId: 's1', number: '002', name: 'Ivysaur', dexIds: [2], variants: ['normal'] },
    ]);
    const id = await createTemplateBinder(t.db, {
      name: 'Dex',
      layout: '3x3',
      scope: { type: 'pokedex', from: 1, to: 3 },
    });
    const rows = t.raw
      .prepare(
        `SELECT s.dex_number AS dex, s.card_id AS card, s.seen_card_id AS seen FROM slots s
         JOIN pages p ON p.id = s.page_id WHERE p.binder_id = ? ORDER BY p.page_index, s.slot_index`,
      )
      .all(id)
      .map((r) => ({ ...(r as { dex: number | null; card: string | null; seen: string | null }) }));
    expect(rows.slice(0, 3)).toEqual([
      { dex: 1, card: null, seen: null },
      { dex: 2, card: null, seen: null },
      { dex: null, card: null, seen: null },
    ]);
  });

  it('records a card owned before creation as seen, so nothing is pending', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], setCards(3));
    own(t.raw, 's1-002', 'normal');
    const id = await createTemplateBinder(t.db, {
      name: 'Set',
      layout: '3x3',
      scope: { type: 'set', setId: 's1', mode: 'complete' },
    });
    const state = await getTemplateState(t.db, id);
    expect(state.pending).toEqual([]);
    const second = state.pockets[1];
    expect(state.shownCardId.get(second.slotId)).toBe('s1-002');
  });

  it('refuses an empty scope and writes nothing', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], []);
    await expect(
      createTemplateBinder(t.db, {
        name: 'Empty',
        layout: '3x3',
        scope: { type: 'set', setId: 's1', mode: 'complete' },
      }),
    ).rejects.toThrow('This binder would be empty. Try again after the card download finishes.');
    expect(binderCount()).toBe(0);
  });

  it('refuses growth past the backup limit and writes nothing', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], setCards(3));
    // Fill the slots table to just under MAX_ROWS (100000) with one filler binder.
    t.raw
      .prepare(
        `INSERT INTO binders (id, name, layout, sort_strategy, variant_stacking, created_at, updated_at)
         VALUES ('filler', 'filler', '3x3', 'custom', 0, 0, 0)`,
      )
      .run();
    t.raw.prepare("INSERT INTO pages (id, binder_id, page_index) VALUES ('filler-p0', 'filler', 0)").run();
    t.raw
      .prepare(
        `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 99995)
         INSERT INTO slots (id, page_id, slot_index) SELECT 'f' || i, 'filler-p0', i FROM n`,
      )
      .run();
    await expect(
      createTemplateBinder(t.db, {
        name: 'Big',
        layout: '3x3',
        scope: { type: 'set', setId: 's1', mode: 'complete' },
      }),
    ).rejects.toThrow('too big to back up');
    expect(binderCount()).toBe(1);
  });
});

describe('syncTemplatePockets', () => {
  const scope = { type: 'set', setId: 's1', mode: 'complete' } as const;

  it('fills the first trailing unkeyed slot without moving anything', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], setCards(10));
    const id = await createTemplateBinder(t.db, { name: 'S', layout: '3x3', scope });
    const before = binderPockets(t.raw, id);
    seedCatalogue(t.raw, [], [{ id: 's1-011', setId: 's1', number: '011', name: 'New', variants: ['normal'] }]);

    const result = await syncTemplatePockets(t.db, id);

    expect(result).toEqual({ pocketsAdded: 1 });
    expect(pageCount(id)).toBe(2);
    const after = binderPockets(t.raw, id);
    expect(after.map((p) => p.id)).toEqual(before.map((p) => p.id));
    expect(after[10].card_id).toBe('s1-011');
    expect(after.slice(0, 10)).toEqual(before.slice(0, 10));
  });

  it('adds a page when the last page is full', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], setCards(9));
    const id = await createTemplateBinder(t.db, { name: 'S', layout: '3x3', scope });
    expect(pageCount(id)).toBe(1);
    seedCatalogue(t.raw, [], [{ id: 's1-010', setId: 's1', number: '010', name: 'New', variants: ['normal'] }]);

    expect(await syncTemplatePockets(t.db, id)).toEqual({ pocketsAdded: 1 });
    expect(pageCount(id)).toBe(2);
    expect(binderPockets(t.raw, id)[9].card_id).toBe('s1-010');
  });

  it('shows an owned new card as put in', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], setCards(3));
    const id = await createTemplateBinder(t.db, { name: 'S', layout: '3x3', scope });
    seedCatalogue(t.raw, [], [{ id: 's1-004', setId: 's1', number: '004', name: 'New', variants: ['normal'] }]);
    own(t.raw, 's1-004', 'normal');

    await syncTemplatePockets(t.db, id);
    const state = await getTemplateState(t.db, id);

    expect(state.pending).toHaveLength(1);
    expect(state.pending[0]).toMatchObject({ kind: 'putIn', cardId: 's1-004', ordinal: 3 });
  });

  it('adds nothing when the scope is already covered', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], setCards(3));
    const id = await createTemplateBinder(t.db, { name: 'S', layout: '3x3', scope });
    expect(await syncTemplatePockets(t.db, id)).toEqual({ pocketsAdded: 0 });
  });
});

describe('catalogue loading', () => {
  it('lists artists from the catalogue', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [
      { id: 'a', setId: 's1', number: '1', name: 'A', illustrator: 'Mitsuhiro Arita', variants: ['normal'] },
      { id: 'b', setId: 's1', number: '2', name: 'B', illustrator: null, variants: ['normal'] },
    ]);
    expect(await listArtists(t.db)).toEqual([{ key: 'mitsuhiroarita', name: 'Mitsuhiro Arita', cardCount: 1 }]);
  });

  it('loads only the set for a set scope and only illustrated cards for an artist scope', async () => {
    seedCatalogue(
      t.raw,
      [
        { id: 's1', releaseDate: '2026-01-01' },
        { id: 's2', releaseDate: '2026-02-01' },
      ],
      [
        { id: 'a', setId: 's1', number: '1', name: 'A', illustrator: 'X', variants: ['normal'] },
        { id: 'b', setId: 's2', number: '1', name: 'B', illustrator: null, variants: ['normal'] },
      ],
    );
    const bySet = await loadScopeCatalogue(t.db, { type: 'set', setId: 's2', mode: 'complete' });
    expect(bySet.cards.map((c) => c.id)).toEqual(['b']);
    const byArtist = await loadScopeCatalogue(t.db, { type: 'artist', artist: 'X' });
    expect(byArtist.cards.map((c) => c.id)).toEqual(['a']);
  });
});
