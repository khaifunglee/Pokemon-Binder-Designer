import {
  binderPockets,
  fillSlot,
  openTestDb,
  own,
  seedBinder,
  seedCatalogue,
  seedCards,
  type SeedCatalogueCard,
  type TestDb,
} from './helpers/nodeSqliteDb';
import { computeMovePlan } from '../movePlan';
import { applyOrganizePlan, buildOrganizePlan } from '../organize';
import { deletePage, movePage } from '../pageService';
import {
  countColourTodos,
  getColourOverride,
  getResolvedColourGroup,
  listColourTodos,
  saveColourReading,
} from '../colourService';
import { defaultGroupOrder } from '../../lib/binder/groupKeys';
import { UserFacingError } from '../../lib/userFacingError';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `edge-uuid-${++n}` };
});

let t: TestDb;
beforeEach(() => {
  t = openTestDb();
});
afterEach(() => t.close());

const SETS = [{ id: 'A', releaseDate: '2020-01-01' }];

function card(id: string, number: string): SeedCatalogueCard {
  return { id, setId: 'A', number, name: `Card ${id}`, variants: ['normal', 'holofoil'] };
}

function setMeta(cardId: string, meta: { rarity?: string | null; types?: string[]; image?: string | null }): void {
  t.raw
    .prepare('UPDATE cards SET rarity = ?, types = ?, image_small_uri = ? WHERE id = ?')
    .run(meta.rarity ?? null, JSON.stringify(meta.types ?? []), meta.image ?? null, cardId);
}

/** Cards c1..cN in set A, all Common unless the test says otherwise. */
function seedCommonCards(count: number): string[] {
  const list = Array.from({ length: count }, (_, i) => card(`c${i + 1}`, String(i + 1)));
  seedCatalogue(t.raw, SETS, list);
  for (const c of list) setMeta(c.id, { rarity: 'Common', types: ['Fire'] });
  return list.map((c) => c.id);
}

/** Like seedBinder but with any layout and page count; slot ids are `${id}-p${page}-s${slot}`. */
function seedLayoutBinder(id: string, layout: '2x2' | '3x3' | '3x4' | '4x4', pageTotal: number, slotsPerPage: number): void {
  t.raw
    .prepare(
      `INSERT INTO binders (id, name, layout, sort_strategy, variant_stacking, created_at, updated_at)
       VALUES (?, ?, ?, 'custom', 0, 0, 0)`,
    )
    .run(id, id, layout);
  for (let p = 0; p < pageTotal; p++) {
    t.raw.prepare('INSERT INTO pages (id, binder_id, page_index) VALUES (?, ?, ?)').run(`${id}-p${p}`, id, p);
    for (let s = 0; s < slotsPerPage; s++) {
      t.raw.prepare('INSERT INTO slots (id, page_id, slot_index) VALUES (?, ?, ?)').run(`${id}-p${p}-s${s}`, `${id}-p${p}`, s);
    }
  }
}

const filledCardIds = (binderId: string) =>
  binderPockets(t.raw, binderId)
    .map((p) => p.card_id)
    .filter((id): id is string => id !== null);

const pageTotal = (binderId: string) =>
  Number((t.raw.prepare('SELECT count(*) AS n FROM pages WHERE binder_id = ?').get(binderId) as { n: number }).n);

const ALL_STRATEGIES = ['energy-type', 'colour-gradient', 'pokedex', 'rarity', 'master-set'] as const;

describe('organize plans on awkward binders', () => {
  it.each(ALL_STRATEGIES)('plans %s for a binder with no cards as an all-empty plan that adds nothing', (strategy) => {
    seedBinder(t.raw, 'e', 1, false);
    const plan = buildOrganizePlan(t.db, 'e', strategy);
    expect(plan.movedCount).toBe(0);
    expect(plan.pagesToAdd).toBe(0);
    expect(plan.pendingColourCount).toBe(0);
    expect(plan.target.every((pocket) => pocket === null)).toBe(true);
    expect(applyOrganizePlan(t.db, plan)).toEqual({ status: 'applied', changed: 0 });
  });

  it.each(ALL_STRATEGIES)('keeps a lone card in %s order at pocket 0', (strategy) => {
    seedCommonCards(1);
    seedBinder(t.raw, 'one', 1, false);
    fillSlot(t.raw, 'one-p0-s5', 'c1', 'normal');
    const plan = buildOrganizePlan(t.db, 'one', strategy);
    expect(plan.target[0]?.cardId).toBe('c1');
    expect(plan.target.filter((pocket) => pocket !== null)).toHaveLength(1);
    expect(plan.targetSource[0]).toBe(5);
    expect(plan.movedCount).toBe(1);
  });

  it('puts every card in one Pending group when no colour has been read yet', () => {
    const ids = seedCommonCards(5);
    for (const id of ids) setMeta(id, { rarity: 'Ultra Rare', types: ['Fire'], image: `https://img/${id}` });
    seedBinder(t.raw, 'p', 1, false);
    ids.forEach((id, i) => fillSlot(t.raw, `p-p0-s${i}`, id, 'normal'));

    const plan = buildOrganizePlan(t.db, 'p', 'colour-gradient');

    expect(plan.pendingColourCount).toBe(5);
    expect(plan.groups).toEqual([{ key: 'pending', start: 0, end: 5 }]);
    // Pending cards fall back to master-set order, so nothing is lost or reordered randomly.
    expect(plan.target.slice(0, 5).map((c) => c?.cardId)).toEqual(ids);
    expect(applyOrganizePlan(t.db, plan)).toEqual({ status: 'applied', changed: 0 });
  });

  it('packs a binder that is a single group without padding or extra pages', () => {
    const ids = seedCommonCards(10);
    seedBinder(t.raw, 'g', 2, false);
    [...ids].reverse().forEach((id, i) => fillSlot(t.raw, `g-p${Math.floor(i / 9)}-s${i % 9}`, id, 'normal'));

    const plan = buildOrganizePlan(t.db, 'g', 'rarity');

    expect(plan.groups).toEqual([{ key: 'common', start: 0, end: 10 }]);
    expect(plan.pagesToAdd).toBe(0);
    applyOrganizePlan(t.db, plan);
    expect(filledCardIds('g')).toEqual(ids);
  });

  it('adds exactly the pages a 4x4 binder needs and fills them without dropping a card', () => {
    // 16 cards fill a one-page 4x4 binder; one of them is Hyper Rare, so its group starts a fresh page.
    const ids = seedCommonCards(16);
    seedCatalogue(t.raw, [], [card('rare-1', '99')]);
    setMeta('rare-1', { rarity: 'Hyper Rare' });
    seedLayoutBinder('big', '4x4', 1, 16);
    ids.forEach((id, i) => fillSlot(t.raw, `big-p0-s${i}`, id, 'normal'));
    fillSlot(t.raw, 'big-p0-s0', 'rare-1', 'normal'); // replaces c1: 15 commons + 1 hyper rare
    const plan = buildOrganizePlan(t.db, 'big', 'rarity');
    expect(plan.slotsPerPage).toBe(16);
    expect(plan.groups.map((g) => g.key)).toEqual(['common', 'gold']);
    expect(plan.pagesToAdd).toBe(1);
    expect(plan.target).toHaveLength(32);

    applyOrganizePlan(t.db, plan);

    expect(pageTotal('big')).toBe(2);
    const filled = filledCardIds('big');
    expect(filled).toHaveLength(16);
    expect(new Set(filled).size).toBe(16);
    expect(binderPockets(t.raw, 'big')[16].card_id).toBe('rare-1');
  });

  it('copes with a 2x2 binder whose pocket count is not a multiple of the page size', () => {
    // 9 pockets on 2x2 pages (4 per page): a state a layout change or a bad restore could leave.
    const ids = seedCommonCards(6);
    seedCatalogue(t.raw, [], [card('gold', '50')]);
    setMeta('gold', { rarity: 'Secret Rare' });
    seedLayoutBinder('odd', '2x2', 1, 9);
    [...ids, 'gold'].forEach((id, i) => fillSlot(t.raw, `odd-p0-s${i}`, id, 'normal'));

    const plan = buildOrganizePlan(t.db, 'odd', 'rarity');

    // Commons fill 0-5 and pad to 8; gold starts at 8. That is pocket 9 of 9, so no page is added.
    expect(plan.groups).toEqual([
      { key: 'common', start: 0, end: 6 },
      { key: 'gold', start: 8, end: 9 },
    ]);
    expect(plan.pagesToAdd).toBe(0);
    expect(plan.target).toHaveLength(9);
    applyOrganizePlan(t.db, plan);
    expect(filledCardIds('odd')).toHaveLength(7);
  });

  it('adds whole pages when a ragged binder overflows, keeping every card once', () => {
    const ids = seedCommonCards(5);
    seedCatalogue(t.raw, [], [card('gold', '50')]);
    setMeta('gold', { rarity: 'Secret Rare' });
    seedLayoutBinder('odd2', '2x2', 1, 9);
    // Fill 6 pockets of the 9: commons 0-4 (pad to 8) then gold at 8; use a second group to overflow.
    [...ids, 'gold'].forEach((id, i) => fillSlot(t.raw, `odd2-p0-s${i}`, id, 'normal'));
    seedCatalogue(t.raw, [], [card('promo', '60')]);
    setMeta('promo', { rarity: 'Promo' });
    fillSlot(t.raw, 'odd2-p0-s6', 'promo', 'normal');

    const plan = buildOrganizePlan(t.db, 'odd2', 'rarity');
    // common 0-4, pad to 8, gold 8, pad to 12, promo 12: 13 pockets, 9 exist, 4 more = one 2x2 page.
    expect(plan.pagesToAdd).toBe(1);
    expect(plan.target).toHaveLength(13);

    expect(applyOrganizePlan(t.db, plan).status).toBe('applied');
    expect(filledCardIds('odd2').sort()).toEqual([...ids, 'gold', 'promo'].sort());
  });
});

describe('variant stacking', () => {
  it.each([true, false])('keeps every pocket of a card with two variants when stacking is %s', (stacking) => {
    seedCommonCards(2);
    seedBinder(t.raw, 'v', 1, stacking);
    fillSlot(t.raw, 'v-p0-s4', 'c2', 'holofoil');
    fillSlot(t.raw, 'v-p0-s2', 'c1', 'normal');
    fillSlot(t.raw, 'v-p0-s7', 'c1', 'holofoil');

    const plan = buildOrganizePlan(t.db, 'v', 'master-set');
    applyOrganizePlan(t.db, plan);

    expect(binderPockets(t.raw, 'v').filter((p) => p.card_id !== null).map((p) => `${p.card_id}:${p.variant}`)).toEqual([
      'c1:normal',
      'c1:holofoil',
      'c2:holofoil',
    ]);
    const stored = t.raw.prepare('SELECT variant_stacking AS s FROM binders WHERE id = ?').get('v') as { s: number };
    expect(stored.s).toBe(stacking ? 1 : 0);
  });
});

describe('applying a plan more than once or late', () => {
  function seedOutOfOrder(): void {
    seedCommonCards(3);
    seedBinder(t.raw, 'o', 1, false);
    fillSlot(t.raw, 'o-p0-s0', 'c3', 'normal');
    fillSlot(t.raw, 'o-p0-s1', 'c1', 'normal');
    fillSlot(t.raw, 'o-p0-s2', 'c2', 'normal');
  }

  it('answers stale the second time and leaves each card exactly once', () => {
    seedOutOfOrder();
    const plan = buildOrganizePlan(t.db, 'o', 'master-set');
    expect(applyOrganizePlan(t.db, plan).status).toBe('applied');
    const afterFirst = binderPockets(t.raw, 'o');

    expect(applyOrganizePlan(t.db, plan)).toEqual({ status: 'stale' });
    expect(binderPockets(t.raw, 'o')).toEqual(afterFirst);
    expect(filledCardIds('o')).toEqual(['c1', 'c2', 'c3']);
  });

  it('is stale for a growing plan the second time and does not add pages twice', () => {
    seedCommonCards(2);
    seedCatalogue(t.raw, [], [card('gold', '50')]);
    setMeta('gold', { rarity: 'Secret Rare' });
    seedBinder(t.raw, 'gr', 1, false);
    fillSlot(t.raw, 'gr-p0-s3', 'gold', 'normal');
    fillSlot(t.raw, 'gr-p0-s0', 'c1', 'normal');
    const plan = buildOrganizePlan(t.db, 'gr', 'rarity');
    expect(plan.pagesToAdd).toBe(1);

    applyOrganizePlan(t.db, plan);
    expect(pageTotal('gr')).toBe(2);
    expect(applyOrganizePlan(t.db, plan)).toEqual({ status: 'stale' });
    expect(pageTotal('gr')).toBe(2);
  });

  it('applies a plan that moves nothing again as a harmless no-op', () => {
    seedCommonCards(2);
    seedBinder(t.raw, 'n', 1, false);
    fillSlot(t.raw, 'n-p0-s0', 'c1', 'normal');
    fillSlot(t.raw, 'n-p0-s1', 'c2', 'normal');
    const plan = buildOrganizePlan(t.db, 'n', 'master-set');
    expect(plan.movedCount).toBe(0);
    expect(applyOrganizePlan(t.db, plan)).toEqual({ status: 'applied', changed: 0 });
    expect(applyOrganizePlan(t.db, plan)).toEqual({ status: 'applied', changed: 0 });
    expect(filledCardIds('n')).toEqual(['c1', 'c2']);
  });

  it('still applies after a card left the collection, because placed cards are not tied to ownership', () => {
    seedOutOfOrder();
    own(t.raw, 'c1', 'normal');
    own(t.raw, 'c2', 'normal');
    own(t.raw, 'c3', 'normal');
    const plan = buildOrganizePlan(t.db, 'o', 'master-set');
    t.raw.prepare("DELETE FROM collection WHERE card_id = 'c2'").run();

    expect(applyOrganizePlan(t.db, plan).status).toBe('applied');
    expect(filledCardIds('o')).toEqual(['c1', 'c2', 'c3']);
  });

  it('answers stale and writes nothing when a card was removed from a pocket after the plan', () => {
    seedOutOfOrder();
    const plan = buildOrganizePlan(t.db, 'o', 'master-set');
    fillSlot(t.raw, 'o-p0-s1', null, null);
    const before = binderPockets(t.raw, 'o');

    expect(applyOrganizePlan(t.db, plan)).toEqual({ status: 'stale' });
    expect(binderPockets(t.raw, 'o')).toEqual(before);
    const stored = t.raw.prepare('SELECT sort_strategy AS s FROM binders WHERE id = ?').get('o') as { s: string };
    expect(stored.s).toBe('custom');
  });

  it('answers stale when a page was added after the plan', () => {
    seedOutOfOrder();
    const plan = buildOrganizePlan(t.db, 'o', 'master-set');
    t.raw.prepare("INSERT INTO pages (id, binder_id, page_index) VALUES ('o-extra', 'o', 1)").run();
    t.raw.prepare("INSERT INTO slots (id, page_id, slot_index) VALUES ('o-extra-s0', 'o-extra', 0)").run();
    expect(applyOrganizePlan(t.db, plan)).toEqual({ status: 'stale' });
  });
});

describe('stored group orders that are out of date', () => {
  function seedRarityBinder(): void {
    seedCommonCards(1);
    seedCatalogue(t.raw, [], [card('ult', '70'), card('hyp', '71')]);
    setMeta('ult', { rarity: 'Ultra Rare' });
    setMeta('hyp', { rarity: 'Hyper Rare' });
    seedBinder(t.raw, 'r', 1, false);
    fillSlot(t.raw, 'r-p0-s0', 'c1', 'normal');
    fillSlot(t.raw, 'r-p0-s1', 'ult', 'normal');
    fillSlot(t.raw, 'r-p0-s2', 'hyp', 'normal');
  }
  const storeOrder = (json: string | null) =>
    t.raw.prepare('UPDATE binders SET group_order = ? WHERE id = ?').run(json, 'r');

  it('fills in missing keys and drops unknown ones, so a card in a missing group is still placed', () => {
    seedRarityBinder();
    storeOrder(JSON.stringify({ rarity: ['gold', 'not-a-group', 'gold'] }));

    const plan = buildOrganizePlan(t.db, 'r', 'rarity');

    expect(plan.groupOrder).toHaveLength(defaultGroupOrder('rarity').length);
    expect([...(plan.groupOrder ?? [])].sort()).toEqual([...defaultGroupOrder('rarity')].sort());
    expect(plan.groups.map((g) => g.key)).toEqual(['common', 'ultra', 'gold']);
    // Missing keys are inserted after their nearest earlier default key, so a lone stored 'gold' ends up last.
    applyOrganizePlan(t.db, plan);
    expect(filledCardIds('r')).toHaveLength(3);
  });

  it('treats an empty stored order and an order saved for another strategy as the default', () => {
    seedRarityBinder();
    storeOrder(JSON.stringify({ rarity: [] }));
    expect(buildOrganizePlan(t.db, 'r', 'rarity').groupOrder).toEqual(defaultGroupOrder('rarity'));
    storeOrder(JSON.stringify({ 'energy-type': ['fire'] }));
    expect(buildOrganizePlan(t.db, 'r', 'rarity').groupOrder).toEqual(defaultGroupOrder('rarity'));
  });

  it('repairs a caller-supplied order with unknown keys and keeps the stored order of other strategies on apply', () => {
    seedRarityBinder();
    storeOrder(JSON.stringify({ 'energy-type': ['fire'] }));
    const plan = buildOrganizePlan(t.db, 'r', 'rarity', ['hacked', 'ultra']);
    expect(plan.groups.map((g) => g.key)).toEqual(['common', 'ultra', 'gold']);

    applyOrganizePlan(t.db, plan);

    const stored = JSON.parse(
      (t.raw.prepare('SELECT group_order AS g FROM binders WHERE id = ?').get('r') as { g: string }).g,
    ) as Record<string, string[]>;
    expect(stored['energy-type']).toEqual(['fire']);
    expect(stored.rarity).not.toContain('hacked');
    expect(stored.rarity.indexOf('ultra')).toBeGreaterThan(stored.rarity.indexOf('common'));
  });
});

describe('page moves and deletes on binders of different sizes', () => {
  function seedPages(binderId: string, total: number): void {
    seedCards(t.raw, Array.from({ length: total }, (_, i) => ({ id: `${binderId}-pc${i}`, variants: ['normal'] })));
    seedBinder(t.raw, binderId, total, false);
    for (let p = 0; p < total; p++) fillSlot(t.raw, `${binderId}-p${p}-s0`, `${binderId}-pc${p}`, 'normal');
  }
  const indexes = (binderId: string) =>
    (t.raw.prepare('SELECT page_index AS i FROM pages WHERE binder_id = ? ORDER BY page_index').all(binderId) as { i: number }[]).map(
      (r) => r.i,
    );
  const firstCardPerPage = (binderId: string) =>
    (
      t.raw
        .prepare(
          `SELECT s.card_id AS c FROM slots s JOIN pages p ON p.id = s.page_id
           WHERE p.binder_id = ? AND s.slot_index = 0 ORDER BY p.page_index`,
        )
        .all(binderId) as { c: string | null }[]
    ).map((r) => r.c?.replace(`${binderId}-`, '') ?? null);

  it('moving a page to its own index changes nothing', () => {
    seedPages('m', 3);
    movePage(t.db, 'm', 1, 1);
    expect(firstCardPerPage('m')).toEqual(['pc0', 'pc1', 'pc2']);
    expect(indexes('m')).toEqual([0, 1, 2]);
  });

  it('allows moving the only page onto itself but refuses any other target', () => {
    seedPages('one', 1);
    movePage(t.db, 'one', 0, 0);
    expect(() => movePage(t.db, 'one', 0, 1)).toThrow();
    expect(() => movePage(t.db, 'one', 1, 0)).toThrow();
    expect(indexes('one')).toEqual([0]);
  });

  it('swaps two pages in a two-page binder', () => {
    seedPages('two', 2);
    movePage(t.db, 'two', 0, 1);
    expect(firstCardPerPage('two')).toEqual(['pc1', 'pc0']);
  });

  it.each([-1, 1.5, Number.NaN, 3])('refuses a move to index %s and leaves the order alone', (target) => {
    seedPages('bad', 3);
    expect(() => movePage(t.db, 'bad', 0, target)).toThrow();
    expect(firstCardPerPage('bad')).toEqual(['pc0', 'pc1', 'pc2']);
    expect(indexes('bad')).toEqual([0, 1, 2]);
  });

  it('moves first to last and back in a 40-page binder with indexes staying unique and contiguous', () => {
    seedPages('many', 40);
    movePage(t.db, 'many', 0, 39);
    expect(firstCardPerPage('many')[39]).toBe('pc0');
    movePage(t.db, 'many', 39, 0);
    expect(firstCardPerPage('many')).toEqual(Array.from({ length: 40 }, (_, i) => `pc${i}`));
    expect(indexes('many')).toEqual(Array.from({ length: 40 }, (_, i) => i));
  });

  it('refuses to delete the only page with a user-facing message and keeps its cards', () => {
    seedPages('solo', 1);
    expect(() => deletePage(t.db, 'solo', 'solo-p0')).toThrow(UserFacingError);
    expect(firstCardPerPage('solo')).toEqual(['pc0']);
  });

  it('deletes down to one page, one at a time, then refuses', () => {
    seedPages('shrink', 3);
    deletePage(t.db, 'shrink', 'shrink-p1');
    expect(indexes('shrink')).toEqual([0, 1]);
    deletePage(t.db, 'shrink', 'shrink-p0');
    expect(indexes('shrink')).toEqual([0]);
    expect(firstCardPerPage('shrink')).toEqual(['pc2']);
    expect(() => deletePage(t.db, 'shrink', 'shrink-p2')).toThrow(UserFacingError);
  });

  it("refuses a page id that belongs to another binder and deletes nothing", () => {
    seedPages('x', 2);
    seedPages('y', 2);
    expect(() => deletePage(t.db, 'x', 'y-p0')).toThrow();
    expect(indexes('x')).toEqual([0, 1]);
    expect(indexes('y')).toEqual([0, 1]);
  });

  it('does not touch the slots of other binders when deleting', () => {
    seedPages('x', 3);
    seedPages('y', 3);
    deletePage(t.db, 'x', 'x-p0');
    expect(firstCardPerPage('y')).toEqual(['pc0', 'pc1', 'pc2']);
  });

  it('makes a move list built before a page delete stale, so Done cannot apply it', async () => {
    seedCatalogue(t.raw, SETS, [card('a1', '1'), card('a2', '2'), card('a3', '3')]);
    seedBinder(t.raw, 'ml', 3, false);
    fillSlot(t.raw, 'ml-p0-s0', 'a3', 'normal');
    fillSlot(t.raw, 'ml-p1-s0', 'a2', 'normal');
    fillSlot(t.raw, 'ml-p2-s0', 'a1', 'normal');
    const movePlan = await computeMovePlan(t.db, 'ml', 'master-set');
    expect(movePlan.plan.movedCount).toBeGreaterThan(0);

    deletePage(t.db, 'ml', 'ml-p1');
    const afterDelete = binderPockets(t.raw, 'ml');

    expect(applyOrganizePlan(t.db, movePlan.plan)).toEqual({ status: 'stale' });
    expect(binderPockets(t.raw, 'ml')).toEqual(afterDelete);
  });

  it('makes a move list built before a page move stale', async () => {
    seedCatalogue(t.raw, SETS, [card('a1', '1'), card('a2', '2')]);
    seedBinder(t.raw, 'mv', 2, false);
    fillSlot(t.raw, 'mv-p0-s0', 'a2', 'normal');
    fillSlot(t.raw, 'mv-p1-s0', 'a1', 'normal');
    const movePlan = await computeMovePlan(t.db, 'mv', 'master-set');
    movePage(t.db, 'mv', 0, 1);
    expect(applyOrganizePlan(t.db, movePlan.plan)).toEqual({ status: 'stale' });
  });
});

describe('colour todos when an image changes and changes back', () => {
  const A = 'https://img/c1/a.webp';
  const B = 'https://img/c1/b.webp';
  beforeEach(() => {
    seedCards(t.raw, [{ id: 'c1', variants: ['normal'] }]);
    setMeta('c1', { rarity: 'Ultra Rare', types: ['Water'], image: A });
    seedBinder(t.raw, 'col', 1, false);
    fillSlot(t.raw, 'col-p0-s0', 'c1', 'normal');
  });
  const setImage = (uri: string | null) => t.raw.prepare('UPDATE cards SET image_small_uri = ? WHERE id = ?').run(uri, 'c1');

  it('needs a fresh reading for the new image and accepts the old reading again when the old image returns', () => {
    saveColourReading(t.db, 'c1', A, { artGroup: 'blue', hue: 210, lightness: 0.4 });
    expect(countColourTodos(t.db, 'col')).toBe(0);
    setImage(B);
    expect(listColourTodos(t.db, { binderId: 'col', limit: 100 })).toEqual([{ cardId: 'c1', imageUri: B }]);
    setImage(A);
    expect(countColourTodos(t.db, 'col')).toBe(0);
  });

  it('asks again for the original image once the reading was replaced by one for the new image', () => {
    saveColourReading(t.db, 'c1', A, { artGroup: 'blue', hue: 210, lightness: 0.4 });
    setImage(B);
    saveColourReading(t.db, 'c1', B, { artGroup: 'red', hue: 5, lightness: 0.5 });
    expect(countColourTodos(t.db, 'col')).toBe(0);
    setImage(A);
    expect(listColourTodos(t.db, { binderId: 'col', limit: 100 })).toEqual([{ cardId: 'c1', imageUri: A }]);
  });

  it('retries a no-image card when an image arrives and settles again if it disappears', () => {
    setImage(null);
    saveColourReading(t.db, 'c1', '', 'no-image');
    expect(countColourTodos(t.db, 'col')).toBe(0);
    setImage(A);
    expect(listColourTodos(t.db, { binderId: 'col', limit: 100 })).toEqual([{ cardId: 'c1', imageUri: A }]);
    setImage(null);
    expect(countColourTodos(t.db, 'col')).toBe(0);
  });

  it('counts a card that sits twice in one binder once', () => {
    fillSlot(t.raw, 'col-p0-s1', 'c1', 'normal');
    expect(listColourTodos(t.db, { binderId: 'col', limit: 100 })).toHaveLength(1);
    expect(countColourTodos(t.db, 'col')).toBe(1);
  });

  it('returns nothing for a limit of zero', () => {
    expect(listColourTodos(t.db, { binderId: 'col', limit: 0 })).toEqual([]);
  });
});

describe('colour overrides holding unknown values', () => {
  beforeEach(() => {
    seedCards(t.raw, [{ id: 'c1', variants: ['normal'] }]);
    setMeta('c1', { rarity: 'Ultra Rare', types: ['Water'], image: 'https://img/c1' });
  });

  it.each(['BLUE', 'blue ', 'pending', 'no-image', '', 'constructor', '__proto__'])(
    'ignores a stored override of %j and resolves from the reading',
    (stored) => {
      t.raw.prepare('UPDATE cards SET colour_override = ? WHERE id = ?').run(stored, 'c1');
      saveColourReading(t.db, 'c1', 'https://img/c1', { artGroup: 'green', hue: 120, lightness: 0.4 });
      expect(getColourOverride(t.db, 'c1')).toBeNull();
      expect(getResolvedColourGroup(t.db, 'c1')).toEqual({ group: 'green', override: null });
    },
  );

  it('does not let an unknown override stop a card from being a colour todo', () => {
    seedBinder(t.raw, 'col', 1, false);
    fillSlot(t.raw, 'col-p0-s0', 'c1', 'normal');
    t.raw.prepare("UPDATE cards SET colour_override = 'nonsense' WHERE id = 'c1'").run();
    expect(countColourTodos(t.db, 'col')).toBe(1);
  });

  it('keeps a card with an unknown override in the plan (pending, not dropped)', () => {
    seedBinder(t.raw, 'col', 1, false);
    fillSlot(t.raw, 'col-p0-s0', 'c1', 'normal');
    t.raw.prepare("UPDATE cards SET colour_override = 'nonsense' WHERE id = 'c1'").run();
    const plan = buildOrganizePlan(t.db, 'col', 'colour-gradient');
    expect(plan.target[0]?.cardId).toBe('c1');
    expect(plan.groups).toEqual([{ key: 'pending', start: 0, end: 1 }]);
  });
});
