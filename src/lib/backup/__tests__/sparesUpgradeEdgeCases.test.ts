import { BACKUP_FORMAT, type BackupData, type RawRow } from '../format';
import { upgradeToSpares } from '../sparesUpgrade';
import { parseBackup } from '../validate';
import { withFullPages } from './helpers/fullPages';
import { parseBoolSetting } from '../../settings';

/**
 * Odd values in a v6 (step 3) backup. Migration 0006 compares `quantity > 1`
 * in SQL, where NULL and missing are never > 1, so the backup upgrade must not
 * invent spares or ownership from a count it can't read.
 */

const BINDER = {
  layout: '3x3',
  sort_strategy: 'custom',
  visual_theme: null,
  created_at: 1_700_000_000_000,
  updated_at: 1_700_000_000_000,
};

function v6(slots: RawRow[], collection: RawRow[] = [], stacking = 0): BackupData {
  return {
    binders: [{ id: 'b1', name: 'Kanto', variant_stacking: stacking, ...BINDER }],
    pages: [{ id: 'p1', binder_id: 'b1', page_index: 0 }],
    slots,
    collection,
    manualVariants: [],
    colourOverrides: [],
    settings: {},
  };
}

const slot = (id: string, index: number, cardId: string | null, variant: string | null, quantity: unknown): RawRow => {
  const row: RawRow = { id, page_id: 'p1', slot_index: index, card_id: cardId, variant, condition: null };
  if (quantity !== undefined) row.quantity = quantity as number;
  return row;
};

describe('upgradeToSpares with odd v6 values', () => {
  it.each([
    ['0', 0],
    ['1', 1],
    ['null', null],
  ])('creates no collection row for a pocket with quantity %s', (_label, quantity) => {
    const out = upgradeToSpares(v6([slot('s1', 0, 'c1', 'normal', quantity)]));
    expect(out.collection).toEqual([]);
  });

  // An unreadable count must not read as "more than one" (Number() gives NaN),
  // matching migration 0006, where `quantity > 1` is false for NULL.
  it('creates no collection row for a pocket with no quantity key (SQL treats it as not > 1)', () => {
    const out = upgradeToSpares(v6([slot('s1', 0, 'c1', 'normal', undefined)]));
    expect(out.collection).toEqual([]);
  });

  it('creates no collection row for a pocket with a non-numeric quantity', () => {
    const out = upgradeToSpares(v6([slot('s1', 0, 'c1', 'normal', 'lots')]));
    expect(out.collection).toEqual([]);
  });

  it('does not set spares on an owned row from a pocket with no quantity key', () => {
    const out = upgradeToSpares(
      v6([slot('s1', 0, 'c1', 'normal', undefined)], [{ card_id: 'c1', variant: 'normal', quantity_owned: 1 }]),
    );
    expect(out.collection).toEqual([{ card_id: 'c1', variant: 'normal', quantity_owned: 1, has_spares: 0 }]);
  });

  it.each([
    [0, 0],
    [1, 0],
    [2, 1],
    [null, 0],
    ['3', 1],
    ['x', 0],
  ])('keeps a collection row with quantity_owned %p owned, has_spares %d', (quantityOwned, spares) => {
    const out = upgradeToSpares(v6([], [{ card_id: 'c1', variant: 'normal', quantity_owned: quantityOwned }]));
    expect(out.collection).toEqual([{ card_id: 'c1', variant: 'normal', quantity_owned: 1, has_spares: spares }]);
  });

  it('keeps spares on a stacking-merged variant whose pocket held several copies', () => {
    const out = upgradeToSpares(
      v6([slot('s1', 0, 'c1', 'normal', 1), slot('s2', 1, 'c1', 'reverseHolofoil', 3)], [], 1),
    );
    expect(out.slots.find((s) => s.id === 's2')).toMatchObject({ card_id: null, variant: null });
    expect(out.collection).toEqual([{ card_id: 'c1', variant: 'reverseHolofoil', quantity_owned: 1, has_spares: 1 }]);
  });

  it('keeps every copy of the keeper variant in a stacking binder', () => {
    const out = upgradeToSpares(
      v6(
        [
          slot('s1', 0, 'c1', 'normal', 1),
          slot('s2', 1, 'c1', 'holofoil', 1),
          slot('s3', 2, 'c1', 'normal', 1),
        ],
        [],
        1,
      ),
    );
    expect(out.slots.map((s) => s.card_id)).toEqual(['c1', null, 'c1']);
  });

  it('never removes an owned row, even for a card whose pocket it clears', () => {
    const collection = [
      { card_id: 'c1', variant: 'normal', quantity_owned: 1 },
      { card_id: 'c1', variant: 'holofoil', quantity_owned: 1 },
    ];
    const out = upgradeToSpares(
      v6([slot('s1', 0, 'c1', 'normal', 1), slot('s2', 1, 'c1', 'holofoil', 1)], collection, 1),
    );
    expect(out.collection.map((r) => `${r.card_id}:${r.variant}`).sort()).toEqual(['c1:holofoil', 'c1:normal']);
  });
});

describe('parseBackup on an odd v6 file', () => {
  function fileFor(data: BackupData) {
    return withFullPages({
      format: BACKUP_FORMAT,
      schemaVersion: 6,
      createdAt: '2026-11-25T10:00:00.000Z',
      reason: 'pre-update',
      appVersion: '1.0.0',
      summary: { binders: 1, cards: 1 },
      sets: [{ id: 'sv01', name: 'Set', cardIds: ['c1'] }],
      data,
    });
  }

  // The validator only sees the upgraded shape, where quantity is already
  // dropped, so the upgrade itself must not invent the row.
  it('does not invent ownership from a v6 pocket that lacks its quantity', () => {
    const result = parseBackup(JSON.stringify(fileFor(v6([slot('s1', 0, 'c1', 'normal', undefined)]))));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.restore.collection).toEqual([]);
  });

  it('accepts a v6 file with the two new settings absent and restores none of them', () => {
    const result = parseBackup(JSON.stringify(fileFor(v6([slot('s1', 0, 'c1', 'normal', 1)]))));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.restore.settings).toEqual([]);
  });

  it.each(['TRUE', 'yes', '', '1'])('rejects showVariantBadges = %p as damage', (value) => {
    const data = v6([slot('s1', 0, 'c1', 'normal', 1)]);
    data.settings = { showVariantBadges: value };
    const result = parseBackup(JSON.stringify(fileFor(data)));
    expect(result.ok).toBe(false);
  });

  it('round-trips a v6 file to the current format and back without change', () => {
    const data = v6([slot('s1', 0, 'c1', 'normal', 3), slot('s2', 1, 'c1', 'holofoil', 1)], [], 1);
    const first = parseBackup(JSON.stringify(fileFor(data)));
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = parseBackup(JSON.stringify(first.backup));
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.restore).toEqual(first.restore);
  });
});

describe('parseBoolSetting with absent or garbage values', () => {
  it.each([
    [null, true],
    ['true', true],
    ['false', false],
    ['', true],
    ['FALSE', true],
    [' false', true],
    ['0', true],
    ['garbage', true],
  ])('reads %p as %p (only the exact string "false" turns a setting off)', (value, expected) => {
    expect(parseBoolSetting(value)).toBe(expected);
  });
});
