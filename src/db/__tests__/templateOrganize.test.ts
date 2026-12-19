import {
  collectionRows,
  openTestDb,
  own,
  seedBinder,
  seedCatalogue,
  type SeedCatalogueCard,
  type TestDb,
} from './helpers/nodeSqliteDb';
import { computeMovePlan } from '../movePlan';
import { applyOrganizePlan, autoOrganize, planOrganize, prepareBinderOrganizePlan } from '../organize';
import {
  addTemplateExtra,
  clearCatalogueCache,
  createTemplateBinder,
  flipPocketOwned,
  swapTemplatePockets,
  syncTemplatePockets,
} from '../templateService';
import { normaliseGroupOrder } from '../../lib/binder/groupKeys';
import { growthFitsBackup } from '../../lib/import/limits';
import type { TemplateScope } from '../../lib/template/scope';
import { UserFacingError } from '../../lib/userFacingError';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `uuid-${++n}` };
});
jest.mock('../../lib/import/limits', () => {
  const actual = jest.requireActual<typeof import('../../lib/import/limits')>('../../lib/import/limits');
  return { ...actual, growthFitsBackup: jest.fn(actual.growthFitsBackup) };
});

let t: TestDb;
beforeEach(() => {
  clearCatalogueCache();
  t = openTestDb();
  seedCatalogue(
    t.raw,
    [
      { id: 'old', releaseDate: '2018-01-01' },
      { id: 'new', releaseDate: '2020-01-01' },
    ],
    [
      card('a-1', 'old', 'Ann', ['normal']),
      card('a-2', 'new', 'Ann', ['normal']),
      card('x-2', 'new', 'Bob', ['normal']),
      { id: 'pk-1', setId: 'old', number: '010', name: 'Pikachu', dexIds: [25], variants: ['normal', 'holofoil'] },
      { id: 'pk-2', setId: 'new', number: '011', name: 'Pikachu', dexIds: [25], variants: ['normal'] },
    ],
  );
  // Every card has an image, so colour comes from the overrides set per test.
  t.raw.prepare("UPDATE cards SET image_small_uri = 'https://img/' || id").run();
});
afterEach(() => {
  const actual = jest.requireActual<typeof import('../../lib/import/limits')>('../../lib/import/limits');
  jest.mocked(growthFitsBackup).mockImplementation(actual.growthFitsBackup);
  t.close();
});

function card(id: string, setId: string, illustrator: string, variants: string[]): SeedCatalogueCard {
  return { id, setId, number: id.replace(/\D/g, '').padStart(3, '0'), name: `Card ${id}`, illustrator, variants };
}

/** Ann's two cards (a-1 owned, so its pocket is sleeved; a-2 missing) plus Bob's x-2 as an extra. */
const ARTIST: TemplateScope = { type: 'artist', artist: 'Ann', extras: [{ cardId: 'x-2', variant: null }] };

async function makeArtistBinder(): Promise<string> {
  own(t.raw, 'a-1', 'normal');
  const id = await createTemplateBinder(t.db, { name: 'Ann', layout: '3x3', scope: ARTIST });
  t.raw.prepare('UPDATE binders SET updated_at = 1 WHERE id = ?').run(id);
  return id;
}

interface SlotRow {
  id: string;
  card_id: string | null;
  variant: string | null;
  seen_card_id: string | null;
  dex_number: number | null;
  condition: string | null;
}

function slotRows(binderId: string): SlotRow[] {
  return t.raw
    .prepare(
      `SELECT s.id, s.card_id, s.variant, s.seen_card_id, s.dex_number, s.condition
       FROM slots s JOIN pages p ON p.id = s.page_id
       WHERE p.binder_id = ? ORDER BY p.page_index, s.slot_index`,
    )
    .all(binderId)
    .map((row) => ({ ...(row as unknown as SlotRow) }));
}

const keyedCards = (binderId: string) =>
  slotRows(binderId)
    .map((row) => row.card_id)
    .filter((id): id is string => id !== null);

function binderRow(binderId: string): { sort_strategy: string; group_order: string | null; updated_at: number } {
  return t.raw
    .prepare('SELECT sort_strategy, group_order, updated_at FROM binders WHERE id = ?')
    .get(binderId) as { sort_strategy: string; group_order: string | null; updated_at: number };
}

const pageCount = (binderId: string) =>
  Number((t.raw.prepare('SELECT count(*) AS n FROM pages WHERE binder_id = ?').get(binderId) as { n: number }).n);

const setOverride = (cardId: string, group: string) =>
  t.raw.prepare('UPDATE cards SET colour_override = ? WHERE id = ?').run(group, cardId);
const setRarity = (cardId: string, rarity: string) =>
  t.raw.prepare('UPDATE cards SET rarity = ? WHERE id = ?').run(rarity, cardId);

/** A drag: whole pocket rows (card, variant, seen card) swap places. */
function swapPockets(a: SlotRow, b: SlotRow): void {
  const write = t.raw.prepare('UPDATE slots SET card_id = ?, variant = ?, seen_card_id = ? WHERE id = ?');
  write.run(b.card_id, b.variant, b.seen_card_id, a.id);
  write.run(a.card_id, a.variant, a.seen_card_id, b.id);
}

describe('flexible template sort', () => {
  it('plans and applies a colour sort over every pocket', async () => {
    const id = await makeArtistBinder();
    setOverride('a-1', 'blue');
    setOverride('a-2', 'red');
    setOverride('x-2', 'red');
    const collectionBefore = collectionRows(t.raw);

    const { plan, sleeved, organizeSlots } = await prepareBinderOrganizePlan(t.db, id, 'colour-gradient');
    expect(organizeSlots).toHaveLength(9);
    expect(sleeved?.slice(0, 3)).toEqual([true, false, false]);
    expect(applyOrganizePlan(t.db, plan)).toMatchObject({ status: 'applied' });

    const rows = slotRows(id);
    expect(rows.map((row) => row.card_id)).toEqual(plan.target.map((pocket) => pocket?.cardId ?? null));
    expect(keyedCards(id)).toEqual(['a-2', 'x-2', 'a-1']);
    // The sleeve marker travels with its card; missing pockets stay unsleeved.
    for (const row of rows) expect(row.seen_card_id).toBe(row.card_id === 'a-1' ? 'a-1' : null);
    expect(collectionRows(t.raw)).toEqual(collectionBefore);
    const binder = binderRow(id);
    expect(binder.sort_strategy).toBe('colour-gradient');
    expect(binder.updated_at).toBeGreaterThan(1);
  });

  it('Release order (master-set) restores natural order after a drag', async () => {
    const id = await makeArtistBinder();
    const [first, , third] = slotRows(id);
    swapPockets(first, third);
    expect(keyedCards(id)).toEqual(['x-2', 'a-2', 'a-1']);

    const plan = await planOrganize(t.db, id, 'master-set');
    expect(plan.pagesToAdd).toBe(0);
    expect(applyOrganizePlan(t.db, plan)).toEqual({ status: 'applied', changed: 2 });
    const rows = slotRows(id);
    expect(rows.slice(0, 3).map((row) => [row.card_id, row.seen_card_id])).toEqual([
      ['a-1', 'a-1'],
      ['a-2', null],
      ['x-2', null],
    ]);
    expect(binderRow(id).sort_strategy).toBe('master-set');
  });

  it('sorts a Pokémon master set by pocket, variants included', async () => {
    own(t.raw, 'pk-1', 'holofoil');
    const id = await createTemplateBinder(t.db, {
      name: 'Pika',
      layout: '3x3',
      scope: { type: 'pokemon', dex: 25, mode: 'master', extras: [] },
    });
    const natural = slotRows(id).slice(0, 3).map((row) => [row.card_id, row.variant, row.seen_card_id]);
    expect(natural).toEqual([
      ['pk-1', 'normal', null],
      ['pk-1', 'holofoil', 'pk-1'],
      ['pk-2', 'normal', null],
    ]);
    const [first, second] = slotRows(id);
    swapPockets(first, second);

    await autoOrganize(t.db, id, 'master-set');
    expect(slotRows(id).slice(0, 3).map((row) => [row.card_id, row.variant, row.seen_card_id])).toEqual(natural);
  });

  it('grouped sort adds pages when padding needs them and saves the group order', async () => {
    const id = await makeArtistBinder();
    setRarity('a-1', 'Common');
    setRarity('a-2', 'Rare');
    setRarity('x-2', 'Common');
    const groupOrder = normaliseGroupOrder('rarity', ['rare', 'common']);

    const plan = await planOrganize(t.db, id, 'rarity', groupOrder);
    expect(plan.pagesToAdd).toBe(1);
    expect(applyOrganizePlan(t.db, plan)).toMatchObject({ status: 'applied' });

    expect(pageCount(id)).toBe(2);
    const rows = slotRows(id);
    expect(rows.map((row) => row.card_id)).toEqual(plan.target.map((pocket) => pocket?.cardId ?? null));
    expect(rows[0].card_id).toBe('a-2');
    expect(rows.slice(9, 11).map((row) => row.card_id)).toEqual(['a-1', 'x-2']);
    expect(rows[9].seen_card_id).toBe('a-1');
    expect(JSON.parse(binderRow(id).group_order ?? '{}')).toEqual({ rarity: groupOrder });
  });

  describe('refuses when the binder changed since the plan', () => {
    async function expectStale(change: (binderId: string) => Promise<void> | void): Promise<void> {
      const id = await makeArtistBinder();
      // A drag first, so the plan has pockets to move and a missed stale check would write.
      const [first, , third] = slotRows(id);
      swapPockets(first, third);
      const plan = await planOrganize(t.db, id, 'master-set');
      await change(id);
      const before = slotRows(id);
      const pagesBefore = pageCount(id);
      expect(applyOrganizePlan(t.db, plan)).toEqual({ status: 'stale' });
      expect(slotRows(id)).toEqual(before);
      expect(pageCount(id)).toBe(pagesBefore);
      expect(binderRow(id).sort_strategy).toBe('custom');
    }

    it('after a pocket is marked owned', async () => {
      await expectStale(async (id) => {
        const pocket = slotRows(id).find((row) => row.card_id === 'a-2')!;
        await flipPocketOwned(t.db, pocket.id, 'a-2', 'normal');
      });
    });

    it('after a card is added by hand', async () => {
      await expectStale((id) => addTemplateExtra(t.db, id, 'pk-2', null));
    });

    it('after pockets were swapped', async () => {
      await expectStale((id) => {
        const [first, second] = slotRows(id);
        swapPockets(first, second);
      });
    });
  });

  it('a new card after a sort is appended at the end', async () => {
    const id = await makeArtistBinder();
    setOverride('a-1', 'blue');
    setOverride('a-2', 'red');
    setOverride('x-2', 'red');
    applyOrganizePlan(t.db, await planOrganize(t.db, id, 'colour-gradient'));
    const sorted = slotRows(id).map((row) => row.card_id);

    seedCatalogue(t.raw, [], [card('a-3', 'new', 'Ann', ['normal'])]);
    expect(await syncTemplatePockets(t.db, id)).toEqual({ pocketsAdded: 1 });

    const after = slotRows(id).map((row) => row.card_id);
    const lastSorted = sorted.lastIndexOf('a-1');
    expect(after.slice(0, lastSorted + 1)).toEqual(sorted.slice(0, lastSorted + 1));
    expect(keyedCards(id)).toEqual(['a-2', 'x-2', 'a-1', 'a-3']);
  });

  it('refuses a sort that would outgrow the backup limits', async () => {
    const id = await makeArtistBinder();
    setRarity('a-2', 'Rare');
    const plan = await planOrganize(t.db, id, 'rarity', normaliseGroupOrder('rarity', ['rare', 'common']));
    expect(plan.pagesToAdd).toBe(1);
    const before = slotRows(id);

    jest.mocked(growthFitsBackup).mockReturnValue(false);
    expect(() => applyOrganizePlan(t.db, plan)).toThrow(UserFacingError);
    expect(slotRows(id)).toEqual(before);
    expect(pageCount(id)).toBe(1);
    expect(binderRow(id)).toMatchObject({ sort_strategy: 'custom', group_order: null });
  });

  it('set and Pokédex templates are refused', async () => {
    const setId = await createTemplateBinder(t.db, {
      name: 'Set',
      layout: '3x3',
      scope: { type: 'set', setId: 'old', mode: 'complete' },
    });
    const dexId = await createTemplateBinder(t.db, {
      name: 'Dex',
      layout: '3x3',
      scope: { type: 'pokedex', from: 25, to: 25 },
    });
    for (const id of [setId, dexId]) {
      await expect(prepareBinderOrganizePlan(t.db, id, 'master-set')).rejects.toThrow(
        'collection binders or flexible templates only',
      );
      await expect(autoOrganize(t.db, id, 'rarity')).rejects.toThrow('collection binders or flexible templates only');
    }
  });

  it('collection binders plan as before, with no sleeve list', async () => {
    seedBinder(t.raw, 'col', 1, false);
    t.raw.prepare("UPDATE slots SET card_id = 'a-2', variant = 'normal' WHERE id = 'col-p0-s3'").run();
    const { plan, sleeved } = await prepareBinderOrganizePlan(t.db, 'col', 'master-set');
    expect(sleeved).toBeNull();
    expect(applyOrganizePlan(t.db, plan)).toEqual({ status: 'applied', changed: 2 });
    expect(slotRows('col')[0]).toMatchObject({ card_id: 'a-2', variant: 'normal' });
  });
});

describe('flexible template move list and pocket swap', () => {
  const ownBoth = async () => {
    own(t.raw, 'x-2', 'normal');
    const id = await makeArtistBinder();
    return id;
  };

  it('the move list moves only sleeved pockets', async () => {
    own(t.raw, 'x-2', 'normal');
    const id = await makeArtistBinder();
    setOverride('a-1', 'blue');
    setOverride('a-2', 'red');
    setOverride('x-2', 'red');
    // a-1 and x-2 are owned and acknowledged; a-2 is missing.
    t.raw.prepare('UPDATE slots SET seen_card_id = card_id WHERE card_id IN (?, ?)').run('a-1', 'x-2');
    const missingOrdinal = slotRows(id).findIndex((row) => row.card_id === 'a-2');

    const movePlan = await computeMovePlan(t.db, id, 'colour-gradient');
    expect(movePlan.movingCount).toBe(2);
    const touched = JSON.stringify(movePlan.instructions);
    expect(touched).not.toContain(`"from":${missingOrdinal}`);
    expect(movePlan.nameByOrdinal.has(missingOrdinal)).toBe(false);
    expect(movePlan.nameByOrdinal.size).toBe(2);
  });

  it('the move list refuses with pending cards', async () => {
    const id = await makeArtistBinder();
    own(t.raw, 'a-2', 'normal');
    await expect(computeMovePlan(t.db, id, 'colour-gradient')).rejects.toThrow('Put away your new cards first.');
  });

  it('Done applies the plan shown', async () => {
    const id = await ownBoth();
    setOverride('a-1', 'blue');
    setOverride('a-2', 'red');
    setOverride('x-2', 'red');
    const movePlan = await computeMovePlan(t.db, id, 'colour-gradient');
    expect(applyOrganizePlan(t.db, movePlan.plan)).toMatchObject({ status: 'applied' });
    expect(binderRow(id).sort_strategy).toBe('colour-gradient');
  });

  it('swapTemplatePockets swaps whole pockets and sets custom', async () => {
    const id = await makeArtistBinder();
    const [a, , c] = slotRows(id);
    swapTemplatePockets(t.db, id, a.id, c.id);
    const after = slotRows(id);
    expect(after[0]).toMatchObject({ card_id: c.card_id, variant: c.variant, seen_card_id: c.seen_card_id });
    expect(after[2]).toMatchObject({ card_id: a.card_id, variant: a.variant, seen_card_id: a.seen_card_id });
    expect(after[2].seen_card_id).toBe('a-1');
    const binder = binderRow(id);
    expect(binder.sort_strategy).toBe('custom');
    expect(binder.updated_at).toBeGreaterThan(1);
  });

  it('swapping a pocket with itself changes nothing', async () => {
    const id = await makeArtistBinder();
    const before = slotRows(id);
    swapTemplatePockets(t.db, id, before[0].id, before[0].id);
    expect(slotRows(id)).toEqual(before);
    expect(binderRow(id).updated_at).toBe(1);
  });

  it('swap into an empty filler pocket moves the card', async () => {
    const id = await makeArtistBinder();
    const rows = slotRows(id);
    swapTemplatePockets(t.db, id, rows[0].id, rows[5].id);
    const after = slotRows(id);
    expect(after[0]).toMatchObject({ card_id: null, variant: null, seen_card_id: null });
    expect(after[5]).toMatchObject({ card_id: 'a-1', seen_card_id: 'a-1' });
  });

  it('swap refuses a set template and a slot from another binder', async () => {
    const id = await makeArtistBinder();
    const other = await createTemplateBinder(t.db, { name: 'Bob', layout: '3x3', scope: { type: 'artist', artist: 'Bob', extras: [] } });
    const setId = await createTemplateBinder(t.db, {
      name: 'Set',
      layout: '3x3',
      scope: { type: 'set', setId: 'old', mode: 'complete' },
    });
    const mine = slotRows(id);
    const theirs = slotRows(other);
    const setSlots = slotRows(setId);
    expect(() => swapTemplatePockets(t.db, id, mine[0].id, theirs[0].id)).toThrow();
    expect(() => swapTemplatePockets(t.db, setId, setSlots[0].id, setSlots[1].id)).toThrow();
    expect(slotRows(id)).toEqual(mine);
  });
});
