import {
  fillSlot,
  openTestDb,
  own,
  seedBinder,
  seedCards,
  type TestDb,
} from './helpers/nodeSqliteDb';
import { deleteBinder, updateBinder } from '../binders';
import { removeManualVariant, VariantInUseError } from '../variantService';

jest.mock('expo-crypto', () => ({ randomUUID: () => 'uuid' }));

let t: TestDb;
beforeEach(() => {
  t = openTestDb();
});
afterEach(() => t.close());

/** Whole rows, so a change to any column shows up. */
const rows = (sql: string, ...params: string[]) =>
  t.raw
    .prepare(sql)
    .all(...params)
    .map((row) => ({ ...(row as Record<string, unknown>) }));

const binderRows = (binderId: string) => ({
  binder: rows('SELECT * FROM binders WHERE id = ?', binderId),
  pages: rows('SELECT * FROM pages WHERE binder_id = ? ORDER BY page_index', binderId),
  slots: rows(
    'SELECT s.* FROM slots s JOIN pages p ON p.id = s.page_id WHERE p.binder_id = ? ORDER BY p.page_index, s.slot_index',
    binderId,
  ),
});

const collectionAll = () => rows('SELECT * FROM collection ORDER BY card_id, variant');
const cardRows = () => rows('SELECT * FROM cards ORDER BY id');

/** Two filled binders that share cards, so deleting one could plausibly touch the other. */
function seedTwoBinders(): void {
  seedCards(t.raw, [
    { id: 'c1', variants: ['normal'] },
    { id: 'c2', variants: ['normal', 'holofoil'] },
  ]);
  own(t.raw, 'c1', 'normal', true);
  own(t.raw, 'c2', 'holofoil');
  for (const id of ['gone', 'kept']) {
    seedBinder(t.raw, id, 2, false);
    fillSlot(t.raw, `${id}-p0-s0`, 'c1', 'normal');
    fillSlot(t.raw, `${id}-p1-s4`, 'c2', 'holofoil');
  }
}

describe('deleteBinder', () => {
  it("removes the binder with its pages and pockets", async () => {
    seedTwoBinders();
    await deleteBinder(t.db, 'gone');

    expect(binderRows('gone')).toEqual({ binder: [], pages: [], slots: [] });
    // Pockets are counted without the join too: an orphan would not show through its page.
    expect(rows("SELECT id FROM slots WHERE page_id LIKE 'gone-%'")).toEqual([]);
  });

  it('leaves the collection, the catalogue and the other binders as they were', async () => {
    seedTwoBinders();
    const kept = binderRows('kept');
    const owned = collectionAll();
    const cards = cardRows();

    await deleteBinder(t.db, 'gone');

    expect(binderRows('kept')).toEqual(kept);
    expect(collectionAll()).toEqual(owned);
    expect(cardRows()).toEqual(cards);
  });
});

describe('updateBinder', () => {
  it('renames without touching the layout, sort, theme, group order or pockets', async () => {
    seedTwoBinders();
    t.raw
      .prepare(
        `UPDATE binders SET sort_strategy = 'rarity', variant_stacking = 1,
           visual_theme = '{"accentColor":"#ff0000"}', group_order = '{"rarity":["gold","common"]}'
         WHERE id = 'kept'`,
      )
      .run();
    const before = binderRows('kept');
    const other = binderRows('gone');

    await updateBinder(t.db, 'kept', { name: 'Favourites' });

    const after = binderRows('kept');
    expect(after.binder).toEqual([
      { ...before.binder[0], name: 'Favourites', updated_at: expect.any(Number) },
    ]);
    expect(after.binder[0].updated_at).toBeGreaterThan(0);
    expect(after.pages).toEqual(before.pages);
    expect(after.slots).toEqual(before.slots);
    expect(binderRows('gone')).toEqual(other);
  });
});

describe('removeManualVariant', () => {
  /** 'holofoil' was added by hand; 'normal' is TCGdex's own. */
  function seedManualVariant(): void {
    seedCards(t.raw, [{ id: 'c1', variants: ['normal', 'holofoil'] }]);
    t.raw
      .prepare(`UPDATE cards SET flag_variants = '["normal"]', manual_variants = '["holofoil"]' WHERE id = 'c1'`)
      .run();
    seedBinder(t.raw, 'b', 1, false);
  }

  const variantColumns = () =>
    rows("SELECT variants, manual_variants FROM cards WHERE id = 'c1'").map((r) => ({
      variants: JSON.parse(r.variants as string) as string[],
      manual: JSON.parse(r.manual_variants as string) as string[],
    }))[0];

  const BOTH = { variants: ['normal', 'holofoil'], manual: ['holofoil'] };

  it('refuses a variant the user owns, and keeps it', async () => {
    seedManualVariant();
    own(t.raw, 'c1', 'holofoil');

    await expect(removeManualVariant(t.db, 'c1', 'holofoil')).rejects.toThrow(VariantInUseError);
    expect(variantColumns()).toEqual(BOTH);
  });

  it('refuses a variant placed in a collection binder, and keeps it', async () => {
    seedManualVariant();
    fillSlot(t.raw, 'b-p0-s0', 'c1', 'holofoil');

    await expect(removeManualVariant(t.db, 'c1', 'holofoil')).rejects.toThrow(VariantInUseError);
    expect(variantColumns()).toEqual(BOTH);
  });

  it('removes a variant that is neither owned nor placed', async () => {
    seedManualVariant();
    // The other variant being in use must not pin this one.
    own(t.raw, 'c1', 'normal');
    fillSlot(t.raw, 'b-p0-s0', 'c1', 'normal');

    await removeManualVariant(t.db, 'c1', 'holofoil');

    expect(variantColumns()).toEqual({ variants: ['normal'], manual: [] });
  });

  it.each(['normal', 'reverseHolofoil'])(
    'ignores %s, which was never added by hand, even while it is owned',
    async (variant) => {
      seedManualVariant();
      own(t.raw, 'c1', 'normal');
      const before = cardRows();

      await expect(removeManualVariant(t.db, 'c1', variant)).resolves.toBeUndefined();
      expect(cardRows()).toEqual(before);
    },
  );
});
