import { clearSlot, mergeSlotVariant, swapSlotContents } from '../slots';
import type { SlotRow } from '../schema';
import {
  createTemplateBinder,
  flipPocketOwned,
  setChaseCard,
  syncTemplatePockets,
  clearCatalogueCache,
} from '../templateService';
import {
  binderPockets,
  fillSlot,
  openTestDb,
  seedBinder,
  seedCards,
  seedCatalogue,
  type TestDb,
} from './helpers/nodeSqliteDb';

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

const updatedAt = (binderId: string) =>
  Number((t.raw.prepare('SELECT updated_at FROM binders WHERE id = ?').get(binderId) as { updated_at: number }).updated_at);

const slotRow = (slotId: string): SlotRow =>
  t.raw.prepare('SELECT id, page_id AS pageId, slot_index AS slotIndex, card_id AS cardId, variant, condition FROM slots WHERE id = ?').get(slotId) as unknown as SlotRow;

function seedTwoBinders(): void {
  seedCards(t.raw, [{ id: 'c1', variants: ['normal', 'holofoil'] }]);
  seedBinder(t.raw, 'a', 1, true);
  seedBinder(t.raw, 'b', 1, true);
  fillSlot(t.raw, 'a-p0-s0', 'c1', 'normal');
  fillSlot(t.raw, 'a-p0-s1', 'c1', 'holofoil');
}

describe('collection binder writes bump last modified', () => {
  it('clearSlot bumps its own binder only', async () => {
    seedTwoBinders();
    await clearSlot(t.db, 'a-p0-s0');
    expect(updatedAt('a')).toBeGreaterThan(0);
    expect(updatedAt('b')).toBe(0);
    expect(binderPockets(t.raw, 'a')[0].card_id).toBeNull();
  });

  it('swapSlotContents bumps the binder', () => {
    seedTwoBinders();
    swapSlotContents(t.db, slotRow('a-p0-s0'), slotRow('a-p0-s1'));
    expect(updatedAt('a')).toBeGreaterThan(0);
    expect(updatedAt('b')).toBe(0);
  });

  it('mergeSlotVariant bumps the binder', () => {
    seedTwoBinders();
    mergeSlotVariant(t.db, slotRow('a-p0-s1'), slotRow('a-p0-s0'));
    expect(updatedAt('a')).toBeGreaterThan(0);
  });

  it('clearSlot on an unknown slot changes nothing and does not throw', async () => {
    seedTwoBinders();
    await expect(clearSlot(t.db, 'nope')).resolves.toBeUndefined();
    expect(updatedAt('a')).toBe(0);
    expect(updatedAt('b')).toBe(0);
  });
});

describe('template binder writes', () => {
  const setCards = [1, 2, 3].map((n) => ({
    id: `s1-00${n}`,
    setId: 's1',
    number: `00${n}`,
    name: `Card ${n}`,
    dexIds: [n],
    variants: ['normal'],
  }));

  async function makeTemplate(scope: Parameters<typeof createTemplateBinder>[1]['scope']): Promise<string> {
    seedCatalogue(t.raw, [{ id: 's1', releaseDate: '2026-01-01' }], setCards);
    const id = await createTemplateBinder(t.db, { name: 'T', layout: '3x3', scope });
    t.raw.prepare('UPDATE binders SET updated_at = 1 WHERE id = ?').run(id);
    return id;
  }

  it('automatic pocket sync does not bump last modified', async () => {
    const id = await makeTemplate({ type: 'set', setId: 's1', mode: 'complete' });
    seedCatalogue(t.raw, [], [{ id: 's1-004', setId: 's1', number: '004', name: 'New', variants: ['normal'] }]);
    expect(await syncTemplatePockets(t.db, id)).toEqual({ pocketsAdded: 1 });
    expect(updatedAt(id)).toBe(1);
  });

  it('ticking a pocket owned bumps last modified', async () => {
    const id = await makeTemplate({ type: 'set', setId: 's1', mode: 'complete' });
    const [pocket] = binderPockets(t.raw, id);
    await flipPocketOwned(t.db, pocket.id, 's1-001', 'normal');
    expect(updatedAt(id)).toBeGreaterThan(1);
  });

  it('choosing a chase card bumps last modified', async () => {
    const id = await makeTemplate({ type: 'pokedex', from: 1, to: 1 });
    const [pocket] = binderPockets(t.raw, id);
    await setChaseCard(t.db, pocket.id, 's1-001');
    expect(updatedAt(id)).toBeGreaterThan(1);
  });
});
