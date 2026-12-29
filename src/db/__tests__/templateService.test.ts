import type { TemplateScope } from '../../lib/template/scope';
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
  clearCatalogueCache,
  flipPocketOwned,
  undoPocketToggle,
  acknowledgePending,
  acknowledgePocket,
  setChaseCard,
  computeTemplateRestorePlan,
  applyTemplateRestore,
} from '../templateService';
import { collectionRows } from './helpers/nodeSqliteDb';
import { addManualVariant } from '../variantService';
import * as pocketsModule from '../../lib/template/pockets';
import * as speciesModule from '../../lib/template/species';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `uuid-${++n}` };
});

let t: TestDb;
beforeEach(() => {
  clearCatalogueCache();
  t = openTestDb();
});
afterEach(() => {
  jest.restoreAllMocks();
  t.close();
});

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

  it('refuses a scope the parser rejects and writes nothing', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [
      { id: 'a', setId: 's1', number: '1', name: 'A', illustrator: 'Evil\u202Ename', variants: ['normal'] },
    ]);
    await expect(
      createTemplateBinder(t.db, {
        name: 'Bad',
        layout: '3x3',
        scope: { type: 'artist', artist: 'Evil\u202Ename', extras: [] },
      }),
    ).rejects.toThrow("This binder can't be made from that choice. Pick again.");
    expect(binderCount()).toBe(0);
  });

  it('refuses growth past the backup limit and writes nothing', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], setCards(3));
    // Fill the slots table to just under the growth limit (80000) with one filler binder.
    t.raw
      .prepare(
        `INSERT INTO binders (id, name, layout, sort_strategy, variant_stacking, created_at, updated_at)
         VALUES ('filler', 'filler', '3x3', 'custom', 0, 0, 0)`,
      )
      .run();
    t.raw.prepare("INSERT INTO pages (id, binder_id, page_index) VALUES ('filler-p0', 'filler', 0)").run();
    t.raw
      .prepare(
        `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 79995)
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

  it('never lists a crafted illustrator name as an artist', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [
      { id: 'a', setId: 's1', number: '1', name: 'A', illustrator: 'Tab\tName', variants: ['normal'] },
      { id: 'b', setId: 's1', number: '2', name: 'B', illustrator: 'Evil\u202Ename', variants: ['normal'] },
      { id: 'c', setId: 's1', number: '3', name: 'C', illustrator: 'L'.repeat(101), variants: ['normal'] },
    ]);
    expect((await listArtists(t.db)).map((artist) => artist.name)).toEqual(['Tab Name']);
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
    expect(bySet.natural).toEqual([{ kind: 'card', cardId: 'b', variant: null }]);
    const byArtist = await loadScopeCatalogue(t.db, { type: 'artist', artist: 'X', extras: [] });
    expect(byArtist.natural).toEqual([{ kind: 'card', cardId: 'a', variant: null }]);
  });

  it('builds no species index for set and artist scopes', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [
      { id: 'a', setId: 's1', number: '1', name: 'Pikachu', dexIds: [25], illustrator: 'X', variants: ['normal'] },
    ]);
    const build = jest.spyOn(speciesModule, 'buildSpeciesIndex');
    const byArtist = await loadScopeCatalogue(t.db, { type: 'artist', artist: 'X', extras: [] });
    const bySet = await loadScopeCatalogue(t.db, { type: 'set', setId: 's1', mode: 'complete' });
    expect(build).not.toHaveBeenCalled();
    expect(byArtist.species.cardIdsByDex.size).toBe(0);
    expect(bySet.species.cardIdsByDex.size).toBe(0);
  });

  it('reuses cached artist natural keys until a set is re-ingested', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [
      { id: 'a', setId: 's1', number: '1', name: 'A', illustrator: 'X', variants: ['normal'] },
    ]);
    const scope: TemplateScope = { type: 'artist', artist: 'X', extras: [] };
    const natural = jest.spyOn(pocketsModule, 'naturalPocketKeys');

    await loadScopeCatalogue(t.db, scope);
    await loadScopeCatalogue(t.db, scope);
    expect(natural).toHaveBeenCalledTimes(1);

    t.raw.prepare("UPDATE sets SET cards_ingested_at = 1234 WHERE id = 's1'").run();
    await loadScopeCatalogue(t.db, scope);
    expect(natural).toHaveBeenCalledTimes(2);
  });

  it('appends a pocket when a manual variant is added to a master-set card', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], setCards(2, ['normal']));
    const id = await createTemplateBinder(t.db, {
      name: 'M',
      layout: '3x3',
      scope: { type: 'set', setId: 's1', mode: 'master' },
    });
    // Warm any cache: neither the card count nor cards_ingested_at changes below.
    await getTemplateState(t.db, id);
    await syncTemplatePockets(t.db, id);

    await addManualVariant(t.db, 's1-001', 'holofoil');
    const result = await syncTemplatePockets(t.db, id);

    expect(result).toEqual({ pocketsAdded: 1 });
    const keyed = binderPockets(t.raw, id).filter((p) => p.card_id !== null);
    expect(keyed.filter((p) => p.variant === 'holofoil').map((p) => p.card_id)).toEqual(['s1-001']);
  });

  it('rebuilds an artist scope when a set release date changes', async () => {
    seedCatalogue(
      t.raw,
      [
        { id: 's1', releaseDate: '2026-01-01' },
        { id: 's2', releaseDate: '2026-02-01' },
      ],
      [
        { id: 'a', setId: 's1', number: '1', name: 'A', illustrator: 'X', variants: ['normal'] },
        { id: 'b', setId: 's2', number: '1', name: 'B', illustrator: 'X', variants: ['normal'] },
      ],
    );
    const scope: TemplateScope = { type: 'artist', artist: 'X', extras: [] };
    const before = await loadScopeCatalogue(t.db, scope);
    expect(before.natural.map((k) => (k.kind === 'card' ? k.cardId : ''))).toEqual(['a', 'b']);

    t.raw.prepare("UPDATE sets SET release_date = '2026-03-01' WHERE id = 's1'").run();
    const after = await loadScopeCatalogue(t.db, scope);
    expect(after.natural.map((k) => (k.kind === 'card' ? k.cardId : ''))).toEqual(['b', 'a']);
  });

  it('toggling a pocket on an artist binder neither rebuilds species nor reloads the catalogue', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [
      { id: 'a', setId: 's1', number: '1', name: 'Pikachu', dexIds: [25], illustrator: 'X', variants: ['normal'] },
      { id: 'b', setId: 's1', number: '2', name: 'Raichu', dexIds: [26], illustrator: 'X', variants: ['normal'] },
    ]);
    const id = await createTemplateBinder(t.db, { name: 'X', layout: '3x3', scope: { type: 'artist', artist: 'X', extras: [] } });
    const [first] = binderPockets(t.raw, id);
    // A cold cache, so any catalogue load would have to recompute the natural keys.
    clearCatalogueCache();
    const build = jest.spyOn(speciesModule, 'buildSpeciesIndex');
    const natural = jest.spyOn(pocketsModule, 'naturalPocketKeys');

    const { undo } = await flipPocketOwned(t.db, first.id, 'a', 'normal');
    await undoPocketToggle(t.db, undo);
    await acknowledgePocket(t.db, first.id);
    await acknowledgePending(t.db, id);

    expect(build).not.toHaveBeenCalled();
    expect(natural).not.toHaveBeenCalled();
    expect(collectionRows(t.raw)).toEqual([]);
  });
});

describe('pocket actions', () => {
  const scope = { type: 'set', setId: 's1', mode: 'complete' } as const;

  async function setBinder(count = 3) {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], setCards(count));
    const id = await createTemplateBinder(t.db, { name: 'S', layout: '3x3', scope });
    return { id, pockets: binderPockets(t.raw, id) };
  }

  it('flipping a pocket owned writes collection and leaves nothing pending', async () => {
    const { id, pockets } = await setBinder();
    const { owned, undo } = await flipPocketOwned(t.db, pockets[0].id, 's1-001', 'normal');
    expect(owned).toBe(true);
    expect(undo.previous).toBeNull();
    expect(collectionRows(t.raw)).toEqual([{ card_id: 's1-001', variant: 'normal', has_spares: 0 }]);
    const state = await getTemplateState(t.db, id);
    expect(state.pending).toEqual([]);
    expect(state.pockets[0].seenCardId).toBe('s1-001');
  });

  it('undo after the card changed elsewhere writes the captured state and recomputes seen', async () => {
    const { id, pockets } = await setBinder();
    own(t.raw, 's1-001', 'normal');
    // Acknowledge the owned card, then toggle it off from the pocket.
    await acknowledgePending(t.db, id);
    const { undo } = await flipPocketOwned(t.db, pockets[0].id, 's1-001', 'normal');
    // Elsewhere (checklist) the card is ticked again with spares.
    own(t.raw, 's1-001', 'normal', true);
    await undoPocketToggle(t.db, undo);
    // Absolute previous state: owned without spares.
    expect(collectionRows(t.raw)).toEqual([{ card_id: 's1-001', variant: 'normal', has_spares: 0 }]);
    const state = await getTemplateState(t.db, id);
    expect(state.pending).toEqual([]);
    expect(state.pockets[0].seenCardId).toBe('s1-001');
  });

  it('flipPocketOwned decides direction from the database, so a quick double flip ends not owned', async () => {
    const { id, pockets } = await setBinder();
    const first = await flipPocketOwned(t.db, pockets[0].id, 's1-001', 'normal');
    expect(first.owned).toBe(true);
    const second = await flipPocketOwned(t.db, pockets[0].id, 's1-001', 'normal');
    expect(second.owned).toBe(false);
    expect(second.undo.previous).toEqual({ spares: false });
    expect(collectionRows(t.raw)).toEqual([]);
    expect((await getTemplateState(t.db, id)).pending).toEqual([]);

    await undoPocketToggle(t.db, second.undo);
    expect(collectionRows(t.raw)).toEqual([{ card_id: 's1-001', variant: 'normal', has_spares: 0 }]);
    expect((await getTemplateState(t.db, id)).pending).toEqual([]);
  });

  it('flipPocketOwned keeps spares on the way back via undo', async () => {
    const { pockets } = await setBinder();
    own(t.raw, 's1-001', 'normal', true);
    const flip = await flipPocketOwned(t.db, pockets[0].id, 's1-001', 'normal');
    expect(flip.owned).toBe(false);
    await undoPocketToggle(t.db, flip.undo);
    expect(collectionRows(t.raw)).toEqual([{ card_id: 's1-001', variant: 'normal', has_spares: 1 }]);
  });

  it('acknowledgePocket clears only that pocket from the pending list', async () => {
    const { id, pockets } = await setBinder();
    own(t.raw, 's1-001', 'normal');
    own(t.raw, 's1-002', 'normal');
    expect((await getTemplateState(t.db, id)).pending).toHaveLength(2);
    await acknowledgePocket(t.db, pockets[0].id);
    const state = await getTemplateState(t.db, id);
    expect(state.pending).toEqual([
      expect.objectContaining({ kind: 'putIn', slotId: pockets[1].id, cardId: 's1-002' }),
    ]);
    expect(state.pockets[0].seenCardId).toBe('s1-001');
  });

  it('acknowledgePocket on a dex pocket records the species card now shown', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [
      { id: 's1-001', setId: 's1', number: '001', name: 'Bulbasaur', dexIds: [1], variants: ['normal'] },
      { id: 's1-002', setId: 's1', number: '002', name: 'Ivysaur', dexIds: [2], variants: ['normal'] },
    ]);
    const id = await createTemplateBinder(t.db, {
      name: 'D',
      layout: '3x3',
      scope: { type: 'pokedex', from: 1, to: 2 },
    });
    own(t.raw, 's1-001', 'normal');
    own(t.raw, 's1-002', 'normal');
    const [bulbasaur] = binderPockets(t.raw, id);
    await acknowledgePocket(t.db, bulbasaur.id);
    const state = await getTemplateState(t.db, id);
    expect(state.pockets[0].seenCardId).toBe('s1-001');
    expect(state.pending).toEqual([expect.objectContaining({ kind: 'putIn', cardId: 's1-002' })]);
  });

  it('acknowledgePending clears the pending list', async () => {
    const { id } = await setBinder();
    own(t.raw, 's1-002', 'normal');
    expect((await getTemplateState(t.db, id)).pending).toHaveLength(1);
    await acknowledgePending(t.db, id);
    expect((await getTemplateState(t.db, id)).pending).toEqual([]);
  });

  it('flipPocketOwned refuses a card that is not the pocket card, and writes nothing', async () => {
    const { pockets } = await setBinder();
    await expect(flipPocketOwned(t.db, pockets[0].id, 's1-002', 'normal')).rejects.toThrow(
      'card does not belong to this pocket',
    );
    expect(collectionRows(t.raw)).toEqual([]);
  });

  it('flipPocketOwned refuses a variant the pocket card does not have', async () => {
    const { pockets } = await setBinder();
    await expect(flipPocketOwned(t.db, pockets[0].id, 's1-001', 'reverse')).rejects.toThrow(
      'variant does not belong to this card',
    );
    expect(collectionRows(t.raw)).toEqual([]);
  });

  it('flipPocketOwned on a master pocket refuses any variant but the pocket one', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [
      { id: 's1-001', setId: 's1', number: '001', name: 'A', variants: ['normal', 'reverse'] },
    ]);
    const id = await createTemplateBinder(t.db, {
      name: 'M',
      layout: '3x3',
      scope: { type: 'set', setId: 's1', mode: 'master' },
    });
    const [normalPocket] = binderPockets(t.raw, id);
    await expect(flipPocketOwned(t.db, normalPocket.id, 's1-001', 'reverse')).rejects.toThrow(
      'variant does not belong to this pocket',
    );
    expect(collectionRows(t.raw)).toEqual([]);
  });

  it('flipPocketOwned accepts normal for a card with no variant flags (the tap fallback)', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], setCards(1, []));
    const id = await createTemplateBinder(t.db, { name: 'S', layout: '3x3', scope });
    const [pocket] = binderPockets(t.raw, id);
    const { owned } = await flipPocketOwned(t.db, pocket.id, 's1-001', 'normal');
    expect(owned).toBe(true);
    expect(collectionRows(t.raw)).toEqual([{ card_id: 's1-001', variant: 'normal', has_spares: 0 }]);
  });

  it('flipPocketOwned accepts any listed variant on a complete-set pocket (the menu path)', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], setCards(1, ['normal', 'reverse']));
    const id = await createTemplateBinder(t.db, { name: 'S', layout: '3x3', scope });
    const [pocket] = binderPockets(t.raw, id);
    await flipPocketOwned(t.db, pocket.id, 's1-001', 'reverse');
    expect(collectionRows(t.raw)).toEqual([{ card_id: 's1-001', variant: 'reverse', has_spares: 0 }]);
  });

  it('flipPocketOwned accepts any listed variant on an artist pocket', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [
      { id: 's1-001', setId: 's1', number: '001', name: 'A', illustrator: 'Ken Sugimori', variants: ['normal', 'holo'] },
    ]);
    const id = await createTemplateBinder(t.db, {
      name: 'A',
      layout: '3x3',
      scope: { type: 'artist', artist: 'Ken Sugimori', extras: [] },
    });
    const [pocket] = binderPockets(t.raw, id);
    await flipPocketOwned(t.db, pocket.id, 's1-001', 'holo');
    expect(collectionRows(t.raw)).toEqual([{ card_id: 's1-001', variant: 'holo', has_spares: 0 }]);
  });

  it('flipPocketOwned refuses a dex pocket (those go through the species screen)', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [
      { id: 's1-001', setId: 's1', number: '001', name: 'Bulbasaur', dexIds: [1], variants: ['normal'] },
    ]);
    const id = await createTemplateBinder(t.db, {
      name: 'D',
      layout: '3x3',
      scope: { type: 'pokedex', from: 1, to: 1 },
    });
    const [pocket] = binderPockets(t.raw, id);
    await expect(flipPocketOwned(t.db, pocket.id, 's1-001', 'normal')).rejects.toThrow(
      'card does not belong to this pocket',
    );
    expect(collectionRows(t.raw)).toEqual([]);
  });

  it('setChaseCard refuses a card of another species', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [
      { id: 's1-001', setId: 's1', number: '001', name: 'Bulbasaur', dexIds: [1], variants: ['normal'] },
      { id: 's1-002', setId: 's1', number: '002', name: 'Ivysaur', dexIds: [2], variants: ['normal'] },
    ]);
    const id = await createTemplateBinder(t.db, {
      name: 'D',
      layout: '3x3',
      scope: { type: 'pokedex', from: 1, to: 2 },
    });
    const [bulbasaur] = binderPockets(t.raw, id);
    await expect(setChaseCard(t.db, bulbasaur.id, 's1-002')).rejects.toThrow('chase card is not of this species');
    expect((await getTemplateState(t.db, id)).pockets[0].chaseCardId).toBeNull();
  });

  it('setChaseCard accepts null to clear the chase card', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [
      { id: 's1-001', setId: 's1', number: '001', name: 'Bulbasaur', dexIds: [1], variants: ['normal'] },
    ]);
    const id = await createTemplateBinder(t.db, {
      name: 'D',
      layout: '3x3',
      scope: { type: 'pokedex', from: 1, to: 1 },
    });
    const [pocket] = binderPockets(t.raw, id);
    await setChaseCard(t.db, pocket.id, 's1-001');
    await setChaseCard(t.db, pocket.id, null);
    expect((await getTemplateState(t.db, id)).pockets[0].chaseCardId).toBeNull();
  });

  it('setChaseCard rejects a set pocket', async () => {
    const { pockets } = await setBinder();
    await expect(setChaseCard(t.db, pockets[0].id, 's1-001')).rejects.toThrow(
      'chase cards apply to Pokédex pockets only',
    );
  });

  it('setChaseCard on a dex pocket stores the card and queues a swap', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [
      { id: 's1-001', setId: 's1', number: '001', name: 'Bulbasaur', dexIds: [1], variants: ['normal'] },
      { id: 's1-002', setId: 's1', number: '002', name: 'Bulbasaur', dexIds: [1], variants: ['normal'] },
    ]);
    const id = await createTemplateBinder(t.db, {
      name: 'D',
      layout: '3x3',
      scope: { type: 'pokedex', from: 1, to: 1 },
    });
    own(t.raw, 's1-001', 'normal');
    own(t.raw, 's1-002', 'normal');
    await acknowledgePending(t.db, id);
    const slotId = binderPockets(t.raw, id)[0].id;
    await setChaseCard(t.db, slotId, 's1-002');
    const state = await getTemplateState(t.db, id);
    expect(state.pockets[0].chaseCardId).toBe('s1-002');
    expect(state.pending).toHaveLength(1);
    expect(state.pending[0]).toMatchObject({ kind: 'swap', cardId: 's1-002', isChase: true });
  });
});

describe('restore order', () => {
  const scope = { type: 'set', setId: 's1', mode: 'complete' } as const;

  it('refuses while new cards are pending', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], setCards(3));
    const id = await createTemplateBinder(t.db, { name: 'S', layout: '3x3', scope });
    own(t.raw, 's1-001', 'normal');
    await expect(computeTemplateRestorePlan(t.db, id)).rejects.toThrow('Put away your new cards first.');
  });

  it('apply also refuses while new cards are pending, and changes no pocket', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], setCards(3));
    const id = await createTemplateBinder(t.db, { name: 'S', layout: '3x3', scope });
    const before = binderPockets(t.raw, id);
    own(t.raw, 's1-001', 'normal');
    await expect(applyTemplateRestore(t.db, id, 'any')).rejects.toThrow('Put away your new cards first.');
    expect(binderPockets(t.raw, id)).toEqual(before);
  });

  it('adds new catalogue pockets before planning, so every entry point sees the same binder', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [
      { id: 's1-001', setId: 's1', number: '001', name: 'A', variants: ['normal'] },
      { id: 's1-003', setId: 's1', number: '003', name: 'C', variants: ['normal'] },
    ]);
    const id = await createTemplateBinder(t.db, { name: 'S', layout: '3x3', scope });
    seedCatalogue(t.raw, [], [{ id: 's1-002', setId: 's1', number: '002', name: 'B', variants: ['normal'] }]);

    // No syncTemplatePockets call first: the long-press menu opens Restore order directly.
    const plan = await computeTemplateRestorePlan(t.db, id);

    expect(binderPockets(t.raw, id).slice(0, 3).map((p) => p.card_id)).toEqual(['s1-001', 's1-003', 's1-002']);
    expect(plan.movingCount).toBe(0);
  });

  it('still plans when the binder cannot grow, over its existing pockets', async () => {
    // Nine cards fill the 3x3 page, so the new card below needs a new page.
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], setCards(9));
    const id = await createTemplateBinder(t.db, { name: 'S', layout: '3x3', scope });
    seedCatalogue(t.raw, [], [{ id: 's1-010', setId: 's1', number: '010', name: 'New', variants: ['normal'] }]);
    t.raw
      .prepare(
        `INSERT INTO binders (id, name, layout, sort_strategy, variant_stacking, created_at, updated_at)
         VALUES ('filler', 'filler', '3x3', 'custom', 0, 0, 0)`,
      )
      .run();
    t.raw.prepare("INSERT INTO pages (id, binder_id, page_index) VALUES ('filler-p0', 'filler', 0)").run();
    t.raw
      .prepare(
        `WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 79995)
         INSERT INTO slots (id, page_id, slot_index) SELECT 'f' || i, 'filler-p0', i FROM n`,
      )
      .run();
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    const plan = await computeTemplateRestorePlan(t.db, id);

    expect(plan.movingCount).toBe(0);
  });

  it('plans nothing for an ordered binder', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], setCards(3));
    const id = await createTemplateBinder(t.db, { name: 'S', layout: '3x3', scope });
    own(t.raw, 's1-001', 'normal');
    await acknowledgePending(t.db, id);
    const plan = await computeTemplateRestorePlan(t.db, id);
    expect(plan.movingCount).toBe(0);
    expect(plan.instructions).toEqual([]);
    expect(plan.pagesToAdd).toBe(0);
  });

  it('moves an appended out-of-order card into place and keeps slot ids', async () => {
    // Card 2 is missing from the catalogue at creation, so its pocket is appended later.
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [
      { id: 's1-001', setId: 's1', number: '001', name: 'A', variants: ['normal'] },
      { id: 's1-003', setId: 's1', number: '003', name: 'C', variants: ['normal'] },
    ]);
    const id = await createTemplateBinder(t.db, { name: 'S', layout: '3x3', scope });
    seedCatalogue(t.raw, [], [{ id: 's1-002', setId: 's1', number: '002', name: 'B', variants: ['normal'] }]);
    own(t.raw, 's1-001', 'normal');
    own(t.raw, 's1-002', 'normal');
    own(t.raw, 's1-003', 'normal');
    await syncTemplatePockets(t.db, id);
    await acknowledgePending(t.db, id);
    const before = binderPockets(t.raw, id);
    expect(before.slice(0, 3).map((p) => p.card_id)).toEqual(['s1-001', 's1-003', 's1-002']);

    const plan = await computeTemplateRestorePlan(t.db, id);
    expect(plan.movingCount).toBeGreaterThan(0);
    expect(plan.nameByOrdinal.get(2)).toBe('B');

    await expect(applyTemplateRestore(t.db, id, plan.fingerprint)).resolves.toBe('applied');
    const after = binderPockets(t.raw, id);
    expect(after.map((p) => p.id)).toEqual(before.map((p) => p.id));
    expect(after.slice(0, 3).map((p) => p.card_id)).toEqual(['s1-001', 's1-002', 's1-003']);
    const state = await getTemplateState(t.db, id);
    expect(state.pending).toEqual([]);
    expect((await computeTemplateRestorePlan(t.db, id)).movingCount).toBe(0);
  });
  /** Card 2 joins the catalogue late, so its pocket lands after card 3: one restore move. */
  async function outOfOrderBinder(): Promise<string> {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [
      { id: 's1-001', setId: 's1', number: '001', name: 'A', variants: ['normal'] },
      { id: 's1-003', setId: 's1', number: '003', name: 'C', variants: ['normal'] },
    ]);
    const id = await createTemplateBinder(t.db, { name: 'S', layout: '3x3', scope });
    seedCatalogue(t.raw, [], [{ id: 's1-002', setId: 's1', number: '002', name: 'B', variants: ['normal'] }]);
    for (const cardId of ['s1-001', 's1-002', 's1-003']) own(t.raw, cardId, 'normal');
    await syncTemplatePockets(t.db, id);
    await acknowledgePending(t.db, id);
    return id;
  }

  it("applyTemplateRestore returns 'stale' when a pocket changed after the plan was computed, and writes nothing", async () => {
    const id = await outOfOrderBinder();
    const plan = await computeTemplateRestorePlan(t.db, id);
    expect(plan.movingCount).toBeGreaterThan(0);
    // Another screen swaps the first two pockets (card and acknowledged card move together).
    const [first, second] = binderPockets(t.raw, id);
    const swap = t.raw.prepare('UPDATE slots SET card_id = ?, seen_card_id = ? WHERE id = ?');
    swap.run(second.card_id, second.card_id, first.id);
    swap.run(first.card_id, first.card_id, second.id);
    const changed = binderPockets(t.raw, id);
    const updatedAt = () => (t.raw.prepare('SELECT updated_at FROM binders WHERE id = ?').get(id) as { updated_at: number }).updated_at;
    const updatedBefore = updatedAt();

    await expect(applyTemplateRestore(t.db, id, plan.fingerprint)).resolves.toBe('stale');

    expect(binderPockets(t.raw, id)).toEqual(changed);
    expect(updatedAt()).toBe(updatedBefore);
  });

  it("returns 'stale' when a pocket changes just before the apply transaction starts", async () => {
    const id = await outOfOrderBinder();
    const plan = await computeTemplateRestorePlan(t.db, id);
    const [first, second] = binderPockets(t.raw, id);
    // Stands in for a write landing after apply's own pocket read. Apply opens two transactions:
    // the pocket sync, then the restore write; the swap lands just before the second.
    const transaction = t.db.transaction.bind(t.db);
    let calls = 0;
    jest.spyOn(t.db, 'transaction').mockImplementation(((callback: Parameters<typeof transaction>[0]) => {
      if (++calls === 2) {
        const swap = t.raw.prepare('UPDATE slots SET card_id = ?, seen_card_id = ? WHERE id = ?');
        swap.run(second.card_id, second.card_id, first.id);
        swap.run(first.card_id, first.card_id, second.id);
      }
      return transaction(callback);
    }) as typeof t.db.transaction);

    await expect(applyTemplateRestore(t.db, id, plan.fingerprint)).resolves.toBe('stale');

    expect(calls).toBe(2);
    expect(binderPockets(t.raw, id).slice(0, 3).map((p) => p.card_id)).toEqual(['s1-003', 's1-001', 's1-002']);
  });

  it("returns 'stale' when the plan it re-read differs, even if the pockets match again by the write", async () => {
    const id = await outOfOrderBinder();
    const plan = await computeTemplateRestorePlan(t.db, id);
    const [first, second] = binderPockets(t.raw, id);
    const put = (slotId: string, cardId: string | null) =>
      t.raw.prepare('UPDATE slots SET card_id = ?, seen_card_id = ? WHERE id = ?').run(cardId, cardId, slotId);
    put(first.id, second.card_id);
    put(second.id, first.card_id);
    // The swap is undone just before the restore write, after apply planned over the swapped pockets.
    const transaction = t.db.transaction.bind(t.db);
    let calls = 0;
    jest.spyOn(t.db, 'transaction').mockImplementation(((callback: Parameters<typeof transaction>[0]) => {
      if (++calls === 2) {
        put(first.id, first.card_id);
        put(second.id, second.card_id);
      }
      return transaction(callback);
    }) as typeof t.db.transaction);

    await expect(applyTemplateRestore(t.db, id, plan.fingerprint)).resolves.toBe('stale');

    // Refused before the restore write's transaction opens, so the swap is never undone.
    expect(calls).toBe(1);
    expect(binderPockets(t.raw, id).slice(0, 3).map((p) => p.card_id)).toEqual(['s1-003', 's1-001', 's1-002']);
  });

  it("applyTemplateRestore returns 'applied' with the matching fingerprint", async () => {
    const id = await outOfOrderBinder();
    const plan = await computeTemplateRestorePlan(t.db, id);
    expect(plan.fingerprint).toMatch(/^\d+:[0-9a-f]{8}\|[0-9a-f]{8}$/);

    await expect(applyTemplateRestore(t.db, id, plan.fingerprint)).resolves.toBe('applied');

    expect(binderPockets(t.raw, id).slice(0, 3).map((p) => p.card_id)).toEqual(['s1-001', 's1-002', 's1-003']);
  });
});

describe('pokemon scopes and extras', () => {
  const sets = [
    { id: 'old', releaseDate: '2018-01-01' },
    { id: 'new', releaseDate: '2020-01-01' },
  ];
  const pika = (id: string, setId: string, variants: string[], extra: Partial<SeedCatalogueCard> = {}): SeedCatalogueCard => ({
    id,
    setId,
    number: '001',
    name: 'Pikachu',
    dexIds: [25],
    variants,
    ...extra,
  });
  const cardIdsOf = (binderId: string) => binderPockets(t.raw, binderId).map((p) => p.card_id).filter((c) => c !== null);

  it('creates a pokemon master template with one pocket per card and variant, earliest print first', async () => {
    seedCatalogue(t.raw, sets, [pika('n-1', 'new', ['normal', 'holofoil']), pika('o-1', 'old', [])]);
    const id = await createTemplateBinder(t.db, {
      name: 'P',
      layout: '3x3',
      scope: { type: 'pokemon', dex: 25, mode: 'master', extras: [] },
    });
    const keyed = binderPockets(t.raw, id).filter((p) => p.card_id !== null);
    expect(keyed.map((p) => `${p.card_id}:${p.variant}`)).toEqual(['o-1:null', 'n-1:normal', 'n-1:holofoil']);
  });

  it('a TAG TEAM card counts for each of its Pokémon', async () => {
    seedCatalogue(t.raw, sets, [pika('tag', 'new', ['normal'], { name: 'Pikachu & Zekrom-GX', dexIds: [25, 644] })]);
    for (const dex of [25, 644]) {
      const id = await createTemplateBinder(t.db, {
        name: `D${dex}`,
        layout: '3x3',
        scope: { type: 'pokemon', dex, mode: 'complete', extras: [] },
      });
      expect(cardIdsOf(id)).toEqual(['tag']);
    }
  });

  it('extras get pockets after the in-scope cards', async () => {
    seedCatalogue(t.raw, sets, [
      pika('a-1', 'new', ['normal'], { illustrator: 'X' }),
      pika('a-2', 'old', ['normal'], { illustrator: 'X' }),
      pika('other', 'new', ['normal'], { illustrator: 'Y', name: 'Eevee', dexIds: [133] }),
    ]);
    const id = await createTemplateBinder(t.db, {
      name: 'A',
      layout: '3x3',
      scope: { type: 'artist', artist: 'X', extras: [{ cardId: 'other', variant: null }] },
    });
    expect(cardIdsOf(id)).toEqual(['a-2', 'a-1', 'other']);
    const state = await getTemplateState(t.db, id);
    const extraSlot = binderPockets(t.raw, id).find((p) => p.card_id === 'other');
    expect([...state.removableSlotIds]).toEqual([extraSlot?.id]);
  });

  it('an extra already in scope adds no pocket and is not removable', async () => {
    seedCatalogue(t.raw, sets, [pika('a-1', 'new', ['normal'], { illustrator: 'X' })]);
    const id = await createTemplateBinder(t.db, {
      name: 'A',
      layout: '3x3',
      scope: { type: 'artist', artist: 'X', extras: [{ cardId: 'a-1', variant: null }] },
    });
    expect(cardIdsOf(id)).toEqual(['a-1']);
    expect((await getTemplateState(t.db, id)).removableSlotIds.size).toBe(0);
  });

  it('an extra whose card is not in the catalogue gets no pocket until it is seeded', async () => {
    seedCatalogue(t.raw, sets, [pika('a-1', 'new', ['normal'], { illustrator: 'X' })]);
    const id = await createTemplateBinder(t.db, {
      name: 'A',
      layout: '3x3',
      scope: { type: 'artist', artist: 'X', extras: [{ cardId: 'later', variant: null }] },
    });
    expect(cardIdsOf(id)).toEqual(['a-1']);
    await expect(getTemplateState(t.db, id)).resolves.toBeDefined();

    seedCatalogue(t.raw, sets, [pika('later', 'new', ['normal'], { number: '002', illustrator: 'Y' })]);
    await syncTemplatePockets(t.db, id);
    expect(cardIdsOf(id)).toEqual(['a-1', 'later']);
  });

  it('a new in-scope card is appended at the end after the extras', async () => {
    seedCatalogue(t.raw, sets, [
      pika('p-1', 'old', ['normal']),
      pika('e-1', 'old', ['normal'], { number: '002', name: 'Eevee', dexIds: [133] }),
    ]);
    const id = await createTemplateBinder(t.db, {
      name: 'P',
      layout: '3x3',
      scope: { type: 'pokemon', dex: 25, mode: 'complete', extras: [{ cardId: 'e-1', variant: null }] },
    });
    const before = cardIdsOf(id);
    expect(before).toEqual(['p-1', 'e-1']);
    seedCatalogue(t.raw, sets, [pika('p-2', 'new', ['normal'], { number: '003' })]);
    await syncTemplatePockets(t.db, id);
    expect(cardIdsOf(id)).toEqual([...before, 'p-2']);
  });
});
