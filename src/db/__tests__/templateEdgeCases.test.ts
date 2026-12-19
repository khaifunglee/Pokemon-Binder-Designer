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
  applyTemplateRestore,
  clearCatalogueCache,
  computeTemplateRestorePlan,
  createTemplateBinder,
  getTemplateState,
  loadScopeCatalogue,
  syncTemplatePockets,
} from '../templateService';
import { loadCardsWithSets } from '../templateSetupService';
import * as pocketsModule from '../../lib/template/pockets';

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

const completeScope = { type: 'set', setId: 's1', mode: 'complete' } as const;

describe('applyTemplateRestore', () => {
  it('refuses while new cards are pending and leaves the pockets untouched', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], setCards(3));
    const id = await createTemplateBinder(t.db, { name: 'S', layout: '3x3', scope: completeScope });
    own(t.raw, 's1-001', 'normal');
    const before = binderPockets(t.raw, id);

    await expect(applyTemplateRestore(t.db, id, 'any')).rejects.toThrow('Put away your new cards first.');

    expect(binderPockets(t.raw, id)).toEqual(before);
  });

  it('propagates a sync failure that is not the too-big refusal', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], setCards(2));
    const id = await createTemplateBinder(t.db, { name: 'S', layout: '3x3', scope: completeScope });
    seedCatalogue(t.raw, [], [{ id: 's1-003', setId: 's1', number: '003', name: 'New', variants: ['normal'] }]);
    jest.spyOn(pocketsModule, 'missingPocketKeys').mockImplementation(() => {
      throw new Error('disk exploded');
    });

    await expect(computeTemplateRestorePlan(t.db, id)).rejects.toThrow('disk exploded');
    await expect(applyTemplateRestore(t.db, id, 'any')).rejects.toThrow('disk exploded');
  });
});

describe('Pokédex template binders', () => {
  const dexScope = { type: 'pokedex', from: 1, to: 5 } as const;
  const dexCard = (dex: number): SeedCatalogueCard => ({
    id: `d-${dex}`,
    setId: 's1',
    number: String(dex),
    name: `Mon ${dex}`,
    dexIds: [dex],
    variants: ['normal'],
  });

  it('appends a pocket for a dex number whose first card arrives later', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [dexCard(1), dexCard(2)]);
    const id = await createTemplateBinder(t.db, { name: 'D', layout: '3x3', scope: dexScope });
    seedCatalogue(t.raw, [], [dexCard(4)]);

    expect(await syncTemplatePockets(t.db, id)).toEqual({ pocketsAdded: 1 });

    const state = await getTemplateState(t.db, id);
    const dexOrder = state.pockets.filter((p) => p.key.kind === 'dex').map((p) => (p.key.kind === 'dex' ? p.key.dex : -1));
    expect(dexOrder).toEqual([1, 2, 4]);
    const outOfScopeKinds = state.pockets.filter((p) => state.outOfScope.has(p.slotId)).map((p) => p.key.kind);
    expect(outOfScopeKinds.every((kind) => kind === 'none')).toBe(true);
  });

  it('shows an owned card for the newly added dex pocket as put in', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [dexCard(1)]);
    const id = await createTemplateBinder(t.db, { name: 'D', layout: '3x3', scope: dexScope });
    seedCatalogue(t.raw, [], [dexCard(3)]);
    own(t.raw, 'd-3', 'normal');

    await syncTemplatePockets(t.db, id);
    const state = await getTemplateState(t.db, id);

    expect(state.pending).toHaveLength(1);
    expect(state.pending[0]).toMatchObject({ kind: 'putIn', cardId: 'd-3', ordinal: 1 });
  });

  it('does not add pockets for dex numbers in range that have no cards', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [dexCard(1), dexCard(5)]);
    const id = await createTemplateBinder(t.db, { name: 'D', layout: '3x3', scope: dexScope });
    expect(await syncTemplatePockets(t.db, id)).toEqual({ pocketsAdded: 0 });
    const state = await getTemplateState(t.db, id);
    expect(state.pockets.filter((p) => p.key.kind === 'dex')).toHaveLength(2);
  });
});

describe('master-set binder with a variant-less card', () => {
  const masterScope = { type: 'set', setId: 's1', mode: 'master' } as const;

  it('gives the card one any-variant pocket that fills when any variant is owned', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [
      { id: 's1-001', setId: 's1', number: '001', name: 'Bare', variants: [] },
    ]);
    const id = await createTemplateBinder(t.db, { name: 'M', layout: '3x3', scope: masterScope });
    own(t.raw, 's1-001', 'normal');

    const state = await getTemplateState(t.db, id);

    expect(state.pockets[0].key).toEqual({ kind: 'card', cardId: 's1-001', variant: null });
    expect(state.shownCardId.get(state.pockets[0].slotId)).toBe('s1-001');
    expect(state.pending).toHaveLength(1);
  });

  it('does not add a duplicate pocket on sync', async () => {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], [
      { id: 's1-001', setId: 's1', number: '001', name: 'Bare', variants: [] },
    ]);
    const id = await createTemplateBinder(t.db, { name: 'M', layout: '3x3', scope: masterScope });
    expect(await syncTemplatePockets(t.db, id)).toEqual({ pocketsAdded: 0 });
  });
});

describe('loadCardsWithSets chunking', () => {
  it('returns every card and set when ids exceed one query chunk', async () => {
    const setCount = 450;
    const sets = Array.from({ length: setCount }, (_, i) => ({ id: `set-${i}`, releaseDate: '2026-01-01' }));
    const cards: SeedCatalogueCard[] = sets.map((set, i) => ({
      id: `card-${i}`,
      setId: set.id,
      number: '1',
      name: `Card ${i}`,
      variants: ['normal'],
    }));
    seedCatalogue(t.raw, sets, cards);

    const result = await loadCardsWithSets(t.db, cards.map((c) => c.id));

    expect(result.cards.size).toBe(setCount);
    expect(result.sets.size).toBe(setCount);
    expect(result.cards.get('card-449')?.name).toBe('Card 449');
  });

  it('returns empty maps for no ids', async () => {
    const result = await loadCardsWithSets(t.db, []);
    expect(result.cards.size).toBe(0);
    expect(result.sets.size).toBe(0);
  });
});

describe('artist natural-keys cache', () => {
  it('reorders when the release date of a set other than the newest one changes', async () => {
    seedCatalogue(
      t.raw,
      [
        { id: 's1', releaseDate: '2026-01-01' },
        { id: 's2', releaseDate: '2026-02-01' },
        { id: 's3', releaseDate: '2026-06-01' },
      ],
      [
        { id: 'a', setId: 's1', number: '1', name: 'A', illustrator: 'X', variants: ['normal'] },
        { id: 'b', setId: 's2', number: '1', name: 'B', illustrator: 'X', variants: ['normal'] },
        { id: 'c', setId: 's3', number: '1', name: 'C', illustrator: 'Y', variants: ['normal'] },
      ],
    );
    const scope: TemplateScope = { type: 'artist', artist: 'X', extras: [] };
    const ids = async () =>
      (await loadScopeCatalogue(t.db, scope)).natural.map((k) => (k.kind === 'card' ? k.cardId : ''));
    expect(await ids()).toEqual(['a', 'b']);

    // s1 is neither the newest nor the latest ingested set.
    t.raw.prepare("UPDATE sets SET release_date = '2026-03-01' WHERE id = 's1'").run();

    expect(await ids()).toEqual(['b', 'a']);
  });
});

describe('applyTemplateRestore catalogue order', () => {
  it('is stale when a set release date changes the natural order, and writes nothing', async () => {
    seedCatalogue(
      t.raw,
      [
        { id: 'sa', releaseDate: '2020-01-01' },
        { id: 'sb', releaseDate: '2021-01-01' },
      ],
      [
        { id: 'sa-001', setId: 'sa', number: '001', name: 'A', variants: ['normal'], illustrator: 'Ann' },
        { id: 'sb-001', setId: 'sb', number: '001', name: 'B', variants: ['normal'], illustrator: 'Ann' },
      ],
    );
    const id = await createTemplateBinder(t.db, {
      name: 'Ann',
      layout: '3x3',
      scope: { type: 'artist', artist: 'Ann', extras: [] },
    });
    const plan = await computeTemplateRestorePlan(t.db, id);
    const before = binderPockets(t.raw, id);

    t.raw.prepare("UPDATE sets SET release_date = '2019-01-01' WHERE id = 'sb'").run();
    clearCatalogueCache();

    await expect(applyTemplateRestore(t.db, id, plan.fingerprint)).resolves.toBe('stale');
    expect(binderPockets(t.raw, id)).toEqual(before);
  });
});
