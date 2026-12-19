import { seedBinder, seedCards, fillSlot, openTestDb, type TestDb } from './helpers/nodeSqliteDb';
import {
  countColourTodos,
  getColourOverride,
  getResolvedColourGroup,
  listColourTodos,
  saveColourReading,
  setColourOverride,
} from '../colourService';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `uuid-${++n}` };
});

let t: TestDb;
beforeEach(() => {
  t = openTestDb();
  seedCards(t.raw, [
    { id: 'c1', variants: ['normal'] },
    { id: 'c2', variants: ['normal'] },
    { id: 'c3', variants: ['normal'] },
  ]);
  t.raw.prepare("UPDATE cards SET image_small_uri = 'https://img/' || id || '/low.webp', rarity = 'Ultra Rare', types = '[\"Water\"]'").run();
  seedBinder(t.raw, 'col', 1, false);
  seedBinder(t.raw, 'tpl', 1, false);
  t.raw.prepare("UPDATE binders SET kind = 'template' WHERE id = 'tpl'").run();
  fillSlot(t.raw, 'col-p0-s0', 'c1', 'normal');
  fillSlot(t.raw, 'col-p0-s1', 'c1', 'normal');
  fillSlot(t.raw, 'tpl-p0-s0', 'c2', 'normal');
});
afterEach(() => t.close());

const todos = (binderId = 'col', limit = 100) => listColourTodos(t.db, { binderId, limit });
const ids = (binderId = 'col') => todos(binderId).map((todo) => todo.cardId);

describe('colour todos', () => {
  it('lists distinct cards of the given binder', () => {
    expect(ids()).toEqual(['c1']);
    expect(countColourTodos(t.db, 'col')).toBe(1);
  });

  it('listColourTodos only returns cards in the given binder', () => {
    seedBinder(t.raw, 'col2', 1, false);
    fillSlot(t.raw, 'col2-p0-s0', 'c3', 'normal');
    expect(ids('col')).toEqual(['c1']);
    expect(ids('col2')).toEqual(['c3']);
    // Any binder kind works, so template binders can be sorted by colour later (step 8d).
    expect(ids('tpl')).toEqual(['c2']);
    expect(countColourTodos(t.db, 'col2')).toBe(1);
    expect(countColourTodos(t.db, 'tpl')).toBe(1);
    expect(ids('missing')).toEqual([]);
  });

  it('lists the missing cards of a flexible template too, not just the owned ones', () => {
    t.raw
      .prepare("UPDATE binders SET template_scope = ? WHERE id = 'tpl'")
      .run(JSON.stringify({ type: 'artist', artist: 'Ann', extras: [] }));
    // Template card pockets hold their card whether or not it is owned; only c2 is owned.
    fillSlot(t.raw, 'tpl-p0-s1', 'c3', null);
    t.raw.prepare("UPDATE slots SET seen_card_id = 'c2' WHERE id = 'tpl-p0-s0'").run();
    t.raw.prepare("INSERT INTO collection (card_id, variant, has_spares) VALUES ('c2', 'normal', 0)").run();
    expect(ids('tpl')).toEqual(['c2', 'c3']);
    expect(countColourTodos(t.db, 'tpl')).toBe(2);
  });

  it('drops a card once it has a reading and brings it back when the image changes', () => {
    saveColourReading(t.db, 'c1', 'https://img/c1/low.webp', { artGroup: 'blue', hue: 200, lightness: 0.4 });
    expect(ids()).toEqual([]);
    t.raw.prepare("UPDATE cards SET image_small_uri = 'https://img/new.webp' WHERE id = 'c1'").run();
    expect(ids()).toEqual(['c1']);
    expect(countColourTodos(t.db, 'col')).toBe(1);
  });

  it('treats a reading from another algorithm version as a todo', () => {
    saveColourReading(t.db, 'c1', 'https://img/c1/low.webp', { artGroup: 'blue', hue: 200, lightness: 0.4 });
    t.raw.prepare('UPDATE card_colours SET algorithm_version = 0').run();
    expect(ids()).toEqual(['c1']);
  });

  it('keeps a no-image reading for a card without an image, and retries when one appears', () => {
    t.raw.prepare("UPDATE cards SET image_small_uri = NULL WHERE id = 'c1'").run();
    expect(todos()).toEqual([{ cardId: 'c1', imageUri: null }]);
    saveColourReading(t.db, 'c1', '', 'no-image');
    expect(ids()).toEqual([]);
    t.raw.prepare("UPDATE cards SET image_small_uri = 'https://img/c1.webp' WHERE id = 'c1'").run();
    expect(ids()).toEqual(['c1']);
  });

  it('honours the limit', () => {
    fillSlot(t.raw, 'col-p0-s2', 'c3', 'normal');
    expect(todos('col', 1)).toHaveLength(1);
  });

  it('upserts a reading in place', () => {
    saveColourReading(t.db, 'c1', 'u', { artGroup: 'blue', hue: 200, lightness: 0.4 });
    saveColourReading(t.db, 'c1', 'u', 'no-image');
    const rows = t.raw.prepare('SELECT status, art_group FROM card_colours').all() as { status: string; art_group: string | null }[];
    expect(rows.map((r) => ({ ...r }))).toEqual([{ status: 'no-image', art_group: null }]);
  });
});

describe('colour override', () => {
  it('round-trips and clears with null, without touching binders.updated_at', () => {
    expect(getColourOverride(t.db, 'c1')).toBeNull();
    setColourOverride(t.db, 'c1', 'gold');
    expect(getColourOverride(t.db, 'c1')).toBe('gold');
    setColourOverride(t.db, 'c1', null);
    expect(getColourOverride(t.db, 'c1')).toBeNull();
    const binder = t.raw.prepare("SELECT updated_at FROM binders WHERE id = 'col'").get() as { updated_at: number };
    expect(binder.updated_at).toBe(0);
  });

  it('treats an unknown stored override as no override', () => {
    t.raw.prepare("UPDATE cards SET colour_override = 'mauve' WHERE id = 'c1'").run();
    expect(getColourOverride(t.db, 'c1')).toBeNull();
  });
});

describe('getResolvedColourGroup', () => {
  it('is pending without a reading, then follows the reading, then the override', () => {
    expect(getResolvedColourGroup(t.db, 'c1')).toEqual({ group: 'pending', override: null });
    saveColourReading(t.db, 'c1', 'u', { artGroup: 'green', hue: 120, lightness: 0.4 });
    expect(getResolvedColourGroup(t.db, 'c1')).toEqual({ group: 'green', override: null });
    setColourOverride(t.db, 'c1', 'pink');
    expect(getResolvedColourGroup(t.db, 'c1')).toEqual({ group: 'pink', override: 'pink' });
  });

  it('ignores an unknown stored art group', () => {
    saveColourReading(t.db, 'c1', 'u', { artGroup: 'blue', hue: 1, lightness: 0.4 });
    t.raw.prepare("UPDATE card_colours SET art_group = 'mauve'").run();
    // Falls back to the card's energy type (Water = blue), not a bogus group.
    expect(getResolvedColourGroup(t.db, 'c1').group).toBe('blue');
  });

  it('throws for a missing card', () => {
    expect(() => getResolvedColourGroup(t.db, 'nope')).toThrow();
  });
});
