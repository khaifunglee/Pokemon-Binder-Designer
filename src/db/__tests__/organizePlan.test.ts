import {
  binderPockets,
  fillSlot,
  openTestDb,
  seedBinder,
  seedCatalogue,
  type SeedCatalogueCard,
  type TestDb,
} from './helpers/nodeSqliteDb';
import { addPages, createBinder, duplicateBinder } from '../binders';
import { computeMovePlan } from '../movePlan';
import { applyOrganizePlan, autoOrganize, buildOrganizePlan } from '../organize';
import type { OrganizePlan } from '../organize';
import { pocketFingerprint } from '../../lib/binder/fingerprint';
import { defaultGroupOrder, normaliseGroupOrder } from '../../lib/binder/groupKeys';
import * as organizeLib from '../../lib/binder/organize';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `uuid-${++n}` };
});

let t: TestDb;
beforeEach(() => {
  t = openTestDb();
});
afterEach(() => {
  jest.restoreAllMocks();
  t.close();
});

const SETS = [
  { id: 'A', releaseDate: '2020-01-01' },
  { id: 'B', releaseDate: '2021-01-01' },
];

function card(id: string, setId: string, number: string): SeedCatalogueCard {
  return { id, setId, number, name: `Card ${id}`, variants: ['normal'] };
}

const MASTER_SET_CARDS = [
  card('a1', 'A', '1'),
  card('a2', 'A', '2'),
  card('a3', 'A', '3'),
  card('b1', 'B', '1'),
  card('b2', 'B', '2'),
];

interface CardMeta {
  rarity?: string;
  types?: string[];
  image?: string | null;
  override?: string | null;
}

function setCardMeta(cardId: string, meta: CardMeta): void {
  t.raw
    .prepare('UPDATE cards SET rarity = ?, types = ?, image_small_uri = ?, colour_override = ? WHERE id = ?')
    .run(meta.rarity ?? null, JSON.stringify(meta.types ?? []), meta.image ?? null, meta.override ?? null, cardId);
}

function addReading(cardId: string, artGroup: string | null, hue: number | null, lightness: number | null): void {
  t.raw
    .prepare(
      `INSERT INTO card_colours (card_id, image_uri, algorithm_version, status, art_group, hue, lightness, computed_at)
       VALUES (?, ?, 1, 'measured', ?, ?, ?, 1)`,
    )
    .run(cardId, `https://img/${cardId}`, artGroup, hue, lightness);
}

function binderRow(binderId: string): { sort_strategy: string; group_order: string | null; updated_at: number } {
  return {
    ...(t.raw
      .prepare('SELECT sort_strategy, group_order, updated_at FROM binders WHERE id = ?')
      .get(binderId) as { sort_strategy: string; group_order: string | null; updated_at: number }),
  };
}

const pageCount = (binderId: string) =>
  Number((t.raw.prepare('SELECT count(*) AS n FROM pages WHERE binder_id = ?').get(binderId) as { n: number }).n);

const cardIds = (binderId: string) => binderPockets(t.raw, binderId).map((p) => p.card_id);

const makeTemplate = (binderId: string) =>
  t.raw.prepare("UPDATE binders SET kind = 'template' WHERE id = ?").run(binderId);

const nulls = (n: number) => Array.from({ length: n }, () => null);

/** Two-page 3x3 binder with five cards out of master-set order; b1 already sits where it belongs. */
function seedMasterSetBinder(binderId = 'bx'): void {
  seedCatalogue(t.raw, SETS, MASTER_SET_CARDS);
  seedBinder(t.raw, binderId, 2, false);
  fillSlot(t.raw, `${binderId}-p0-s0`, 'b2', 'normal');
  fillSlot(t.raw, `${binderId}-p0-s1`, 'a3', 'normal');
  fillSlot(t.raw, `${binderId}-p0-s4`, 'a1', 'normal');
  fillSlot(t.raw, `${binderId}-p1-s0`, 'b1', 'normal');
  fillSlot(t.raw, `${binderId}-p1-s3`, 'a2', 'normal');
  t.raw.prepare("UPDATE slots SET condition = 'NM' WHERE id = ?").run(`${binderId}-p0-s4`);
}

/** One-page binder whose master-set order needs a second page (set B starts on a fresh page). */
function seedGrowingBinder(binderId = 'bg'): void {
  seedCatalogue(t.raw, SETS, MASTER_SET_CARDS);
  seedBinder(t.raw, binderId, 1, false);
  fillSlot(t.raw, `${binderId}-p0-s3`, 'a1', 'normal');
  fillSlot(t.raw, `${binderId}-p0-s0`, 'a2', 'normal');
  fillSlot(t.raw, `${binderId}-p0-s8`, 'b1', 'normal');
}

const COLOUR_CARDS = [
  card('red-art', 'A', '1'),
  card('fire-common', 'A', '2'),
  card('fixed-blue', 'A', '3'),
  card('waiting-1', 'A', '4'),
  card('waiting-2', 'A', '5'),
  card('no-art', 'A', '6'),
];

/** Art cards resolve from their reading, override or image; the common resolves from its energy type. */
function seedColourBinder(binderId = 'bc'): void {
  seedCatalogue(t.raw, SETS, COLOUR_CARDS);
  const art = { rarity: 'Illustration rare', types: ['Water'] };
  setCardMeta('red-art', { ...art, image: 'https://img/red-art' });
  addReading('red-art', 'red', 5, 0.5);
  setCardMeta('fire-common', { rarity: 'Common', types: ['Fire'], image: 'https://img/fire-common' });
  setCardMeta('fixed-blue', { ...art, image: 'https://img/fixed-blue', override: 'blue' });
  setCardMeta('waiting-1', { ...art, image: 'https://img/waiting-1' });
  setCardMeta('waiting-2', { ...art, image: 'https://img/waiting-2' });
  setCardMeta('no-art', { ...art, image: null });
  seedBinder(t.raw, binderId, 1, false);
  [...COLOUR_CARDS].reverse().forEach((c, slot) => fillSlot(t.raw, `${binderId}-p0-s${slot}`, c.id, 'normal'));
}

const contents = (cardId: string, condition: string | null = null) => ({ cardId, variant: 'normal', condition });

describe('buildOrganizePlan', () => {
  it('builds the master-set target, sources and moved count for a 2-page 3x3 binder', () => {
    seedMasterSetBinder();
    const current = [
      contents('b2'), contents('a3'), null, null, contents('a1', 'NM'), null, null, null, null,
      contents('b1'), null, null, contents('a2'), null, null, null, null, null,
    ];

    const plan = buildOrganizePlan(t.db, 'bx', 'master-set');

    expect(plan).toEqual<OrganizePlan>({
      binderId: 'bx',
      strategy: 'master-set',
      groupOrder: null,
      fingerprint: pocketFingerprint(current),
      slotsPerPage: 9,
      pagesToAdd: 0,
      current,
      target: [
        contents('a1', 'NM'), contents('a2'), contents('a3'), ...nulls(6),
        contents('b1'), contents('b2'), ...nulls(7),
      ],
      targetSource: [4, 12, 1, ...nulls(6), 9, 0, ...nulls(7)],
      groups: [],
      // b1 keeps pocket 9, so it doesn't count as moved.
      movedCount: 4,
      pendingColourCount: 0,
    });
  });

  it('works out the pages a plan needs and adds their pockets to the target', () => {
    seedGrowingBinder();
    const plan = buildOrganizePlan(t.db, 'bg', 'master-set');
    expect(plan.pagesToAdd).toBe(1);
    expect(plan.current).toHaveLength(9);
    expect(plan.target).toHaveLength(18);
    expect(plan.target[9]).toEqual(contents('b1'));
    expect(plan.targetSource[9]).toBe(8);
  });

  it('gives an empty binder an empty plan', () => {
    seedBinder(t.raw, 'be', 1, false);
    const plan = buildOrganizePlan(t.db, 'be', 'master-set');
    expect(plan.movedCount).toBe(0);
    expect(plan.pagesToAdd).toBe(0);
    expect(plan.target).toEqual(nulls(9));
    expect(plan.targetSource).toEqual(nulls(9));
  });

  it('sorts colour-gradient from stored readings and colour fixes, and counts cards still waiting', () => {
    seedColourBinder();
    const plan = buildOrganizePlan(t.db, 'bc', 'colour-gradient');

    expect(plan.groupOrder).toEqual(defaultGroupOrder('colour-gradient'));
    expect(plan.groups).toEqual([
      { key: 'red', start: 0, end: 2 },
      { key: 'blue', start: 9, end: 10 },
      { key: 'no-image', start: 18, end: 19 },
      { key: 'pending', start: 27, end: 29 },
    ]);
    const placed = plan.target.map((c) => c?.cardId ?? null);
    // The measured red art card sorts before the unmeasured red common.
    expect(placed.slice(0, 2)).toEqual(['red-art', 'fire-common']);
    expect(placed[9]).toBe('fixed-blue');
    expect(placed[18]).toBe('no-art');
    expect(placed.slice(27, 29)).toEqual(['waiting-1', 'waiting-2']);
    expect(plan.pendingColourCount).toBe(2);
    expect(plan.pagesToAdd).toBe(3);
  });

  it('counts no pending colours for other strategies', () => {
    seedColourBinder();
    expect(buildOrganizePlan(t.db, 'bc', 'energy-type').pendingColourCount).toBe(0);
  });

  it('ignores unknown stored colour keys instead of dropping the card', () => {
    seedColourBinder();
    t.raw.prepare("UPDATE cards SET colour_override = 'magenta' WHERE id = 'waiting-1'").run();
    t.raw.prepare("UPDATE card_colours SET art_group = 'teal' WHERE card_id = 'red-art'").run();

    const plan = buildOrganizePlan(t.db, 'bc', 'colour-gradient');

    expect(plan.target.filter((c) => c !== null)).toHaveLength(COLOUR_CARDS.length);
    // An unknown art colour falls back to the energy type (Water = blue).
    expect(plan.groups.find((g) => g.key === 'blue')).toEqual({ key: 'blue', start: 9, end: 11 });
    expect(plan.pendingColourCount).toBe(2);
  });

  it("defaults a grouped sort to the binder's saved order for that strategy", () => {
    seedColourBinder();
    t.raw.prepare(`UPDATE binders SET group_order = '{"colour-gradient":["blue","red"]}' WHERE id = 'bc'`).run();

    const plan = buildOrganizePlan(t.db, 'bc', 'colour-gradient');

    expect(plan.groupOrder).toEqual(normaliseGroupOrder('colour-gradient', ['blue', 'red']));
    expect(plan.groups[0]).toEqual({ key: 'blue', start: 0, end: 1 });
  });

  it('refuses a template binder', () => {
    seedMasterSetBinder('bt');
    makeTemplate('bt');
    expect(() => buildOrganizePlan(t.db, 'bt', 'master-set')).toThrow('collection binders only');
  });

  it('throws before any write when the sequence would drop a card', async () => {
    seedMasterSetBinder();
    const before = binderPockets(t.raw, 'bx');
    jest
      .spyOn(organizeLib, 'buildSequence')
      .mockImplementation((entries) => ({ sequence: entries.slice(1), groups: [] }));

    expect(() => buildOrganizePlan(t.db, 'bx', 'master-set')).toThrow(/drop a card/);
    await expect(autoOrganize(t.db, 'bx', 'master-set')).rejects.toThrow(/drop a card/);
    expect(binderPockets(t.raw, 'bx')).toEqual(before);
    expect(binderRow('bx').sort_strategy).toBe('custom');
  });
});

describe('applyOrganizePlan', () => {
  it('writes the plan and stores the strategy', () => {
    seedMasterSetBinder();
    const plan = buildOrganizePlan(t.db, 'bx', 'master-set');

    // Pockets 0, 1, 2, 4, 10 and 12 change; b1 at 9 stays put.
    expect(applyOrganizePlan(t.db, plan)).toEqual({ status: 'applied', changed: 6 });

    expect(cardIds('bx')).toEqual(['a1', 'a2', 'a3', ...nulls(6), 'b1', 'b2', ...nulls(7)]);
    expect(t.raw.prepare("SELECT condition FROM slots WHERE id = 'bx-p0-s0'").get()).toEqual({ condition: 'NM' });
    const row = binderRow('bx');
    expect(row.sort_strategy).toBe('master-set');
    expect(row.group_order).toBeNull();
    expect(row.updated_at).toBeGreaterThan(0);
  });

  it('creates the pages a plan needs and fills them in the same apply', () => {
    seedGrowingBinder();
    const plan = buildOrganizePlan(t.db, 'bg', 'master-set');

    expect(applyOrganizePlan(t.db, plan)).toEqual({ status: 'applied', changed: 5 });

    expect(pageCount('bg')).toBe(2);
    expect(t.raw.prepare("SELECT page_index FROM pages WHERE binder_id = 'bg' ORDER BY page_index").all()).toEqual([
      { page_index: 0 },
      { page_index: 1 },
    ]);
    expect(cardIds('bg')).toEqual(['a1', 'a2', ...nulls(7), 'b1', ...nulls(8)]);
  });

  it('returns stale and writes nothing when a pocket changed after the plan was built', () => {
    seedGrowingBinder();
    const plan = buildOrganizePlan(t.db, 'bg', 'master-set');
    fillSlot(t.raw, 'bg-p0-s5', 'b2', 'normal');
    const before = binderPockets(t.raw, 'bg');

    expect(applyOrganizePlan(t.db, plan)).toEqual({ status: 'stale' });

    expect(binderPockets(t.raw, 'bg')).toEqual(before);
    expect(pageCount('bg')).toBe(1);
    expect(binderRow('bg')).toEqual({ sort_strategy: 'custom', group_order: null, updated_at: 0 });
  });

  it("stores a custom group order for its strategy and keeps another strategy's order", () => {
    seedColourBinder();
    t.raw.prepare(`UPDATE binders SET group_order = '{"energy-type":["fire","grass"]}' WHERE id = 'bc'`).run();

    const plan = buildOrganizePlan(t.db, 'bc', 'colour-gradient', ['blue', 'red']);
    expect(plan.groupOrder).toEqual(normaliseGroupOrder('colour-gradient', ['blue', 'red']));
    expect(plan.target[0]?.cardId).toBe('fixed-blue');

    expect(applyOrganizePlan(t.db, plan).status).toBe('applied');

    const row = binderRow('bc');
    expect(row.sort_strategy).toBe('colour-gradient');
    expect(JSON.parse(row.group_order ?? 'null')).toEqual({
      'energy-type': ['fire', 'grass'],
      'colour-gradient': plan.groupOrder,
    });
  });

  it('applies an empty plan as zero changes and still stores the strategy', () => {
    seedBinder(t.raw, 'be', 1, false);
    const plan = buildOrganizePlan(t.db, 'be', 'pokedex');

    expect(applyOrganizePlan(t.db, plan)).toEqual({ status: 'applied', changed: 0 });
    expect(binderRow('be').sort_strategy).toBe('pokedex');
  });

  it('refuses a template binder and writes nothing', () => {
    seedMasterSetBinder('bt');
    const plan = buildOrganizePlan(t.db, 'bt', 'master-set');
    makeTemplate('bt');
    const before = binderPockets(t.raw, 'bt');

    expect(() => applyOrganizePlan(t.db, plan)).toThrow('collection binders only');
    expect(binderPockets(t.raw, 'bt')).toEqual(before);
  });

  it('refuses a plan that would drop a card, even when the fingerprint matches', () => {
    seedGrowingBinder();
    const plan = buildOrganizePlan(t.db, 'bg', 'master-set');
    const tampered: OrganizePlan = {
      ...plan,
      target: plan.target.map((c, i) => (i === 9 ? null : c)),
      targetSource: plan.targetSource.map((s, i) => (i === 9 ? null : s)),
    };
    const before = binderPockets(t.raw, 'bg');

    expect(() => applyOrganizePlan(t.db, tampered)).toThrow(/drop a card/);
    expect(binderPockets(t.raw, 'bg')).toEqual(before);
    expect(pageCount('bg')).toBe(1);
    expect(binderRow('bg').sort_strategy).toBe('custom');
  });
});

describe('autoOrganize', () => {
  it('builds and applies in one go and returns the pockets changed', async () => {
    seedGrowingBinder();
    await expect(autoOrganize(t.db, 'bg', 'master-set')).resolves.toBe(5);
    expect(cardIds('bg')).toEqual(['a1', 'a2', ...nulls(7), 'b1', ...nulls(8)]);
    expect(binderRow('bg').sort_strategy).toBe('master-set');
  });

  it('does nothing for the custom strategy', async () => {
    seedGrowingBinder();
    await expect(autoOrganize(t.db, 'bg', 'custom')).resolves.toBe(0);
    expect(pageCount('bg')).toBe(1);
  });

  it('refuses a template binder', async () => {
    seedMasterSetBinder('bt');
    makeTemplate('bt');
    // Flexible templates sort too (step 8d), so the refusal names both; this template has no scope.
    await expect(autoOrganize(t.db, 'bt', 'master-set')).rejects.toThrow(
      'collection binders or flexible templates only',
    );
  });
});

describe('computeMovePlan', () => {
  it('builds the physical move list from the organize plan and returns the plan', async () => {
    seedMasterSetBinder();
    const result = await computeMovePlan(t.db, 'bx', 'master-set');

    expect(result.plan).toEqual(buildOrganizePlan(t.db, 'bx', 'master-set'));
    expect(result.pagesToAdd).toBe(0);
    expect(result.slotsPerPage).toBe(9);
    expect(result.movingCount).toBe(result.plan.movedCount);
    expect(result.nameByOrdinal.get(4)).toBe('Card a1');
    expect(result.instructions.length).toBeGreaterThan(0);
  });

  it("builds a colour-gradient move plan with the binder's saved group order", async () => {
    seedColourBinder();
    t.raw.prepare(`UPDATE binders SET group_order = '{"colour-gradient":["blue","red"]}' WHERE id = 'bc'`).run();

    const result = await computeMovePlan(t.db, 'bc', 'colour-gradient');

    expect(result.plan.groupOrder).toEqual(normaliseGroupOrder('colour-gradient', ['blue', 'red']));
    expect(result.plan.groups[0]).toEqual({ key: 'blue', start: 0, end: 1 });
  });

  it('applies the snapshot target even when a colour reading arrives before Done', async () => {
    seedColourBinder();
    const result = await computeMovePlan(t.db, 'bc', 'colour-gradient');
    expect(result.plan.pendingColourCount).toBe(2);
    // waiting-1 gets measured while the user follows the list; a recompute would now put it under red.
    addReading('waiting-1', 'red', 5, 0.9);

    expect(applyOrganizePlan(t.db, result.plan).status).toBe('applied');

    const placed = cardIds('bc');
    expect(placed.slice(27, 29)).toEqual(['waiting-1', 'waiting-2']);
    expect(placed.slice(0, 2)).toEqual(['red-art', 'fire-common']);
  });

  it('returns stale when a pocket changed after the move list was made', async () => {
    seedGrowingBinder();
    const result = await computeMovePlan(t.db, 'bg', 'master-set');
    fillSlot(t.raw, 'bg-p0-s5', 'b2', 'normal');

    expect(applyOrganizePlan(t.db, result.plan)).toEqual({ status: 'stale' });
  });

  it('refuses a template binder', async () => {
    seedMasterSetBinder('bt');
    makeTemplate('bt');
    await expect(computeMovePlan(t.db, 'bt', 'master-set')).rejects.toThrow('collection binders only');
  });
});

describe('binders.ts transactions', () => {
  it('adds pages with empty pockets to a collection binder', async () => {
    seedBinder(t.raw, 'bp', 1, false);
    const added = await addPages(t.db, 'bp', 2);

    expect(added.map((p) => p.pageIndex)).toEqual([1, 2]);
    expect(pageCount('bp')).toBe(3);
    expect(cardIds('bp')).toEqual(nulls(27));
    expect(binderRow('bp').updated_at).toBeGreaterThan(0);
  });

  it('refuses to add pages to a template binder', async () => {
    seedBinder(t.raw, 'bt', 1, false);
    makeTemplate('bt');
    await expect(addPages(t.db, 'bt', 1)).rejects.toThrow('collection binders only');
    expect(pageCount('bt')).toBe(1);
  });

  it('creates a binder with its pages and pockets', async () => {
    const binder = await createBinder(t.db, { name: 'New', layout: '2x2', pageCount: 2 });
    expect(pageCount(binder.id)).toBe(2);
    expect(cardIds(binder.id)).toEqual(nulls(8));
  });

  it('duplicates a binder with its pockets', async () => {
    seedMasterSetBinder();
    const copy = await duplicateBinder(t.db, 'bx');
    expect(copy.name).not.toBe('bx');
    expect(pageCount(copy.id)).toBe(2);
    expect(cardIds(copy.id)).toEqual(cardIds('bx'));
  });
});
