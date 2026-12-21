import { CURRENT_SCHEMA_VERSION, MIN_SCHEMA_VERSION, type BackupData } from '../format';
import { UPGRADES, upgradeData } from '../upgrades';

const data: BackupData = {
  binders: [],
  pages: [],
  slots: [],
  collection: [],
  manualVariants: [],
  colourOverrides: [],
  settings: {},
};

describe('backup upgrade chain', () => {
  it('has exactly one entry per migration from MIN to CURRENT', () => {
    const expected = Array.from(
      { length: CURRENT_SCHEMA_VERSION - MIN_SCHEMA_VERSION },
      (_, i) => String(MIN_SCHEMA_VERSION + i),
    );
    // Failing here means a migration was added without a backup upgrade step:
    // add UPGRADES[n] (identity if it doesn't touch backed-up tables). See CLAUDE.md.
    expect(Object.keys(UPGRADES).sort((a, b) => Number(a) - Number(b))).toEqual(expected);
  });

  it('current-version data is returned unchanged', () => {
    expect(upgradeData(data, CURRENT_SCHEMA_VERSION)).toEqual(data);
  });

  it('throws when a step is missing', () => {
    expect(() =>
      upgradeData(data, CURRENT_SCHEMA_VERSION, CURRENT_SCHEMA_VERSION + 1),
    ).toThrow();
  });
});

describe('UPGRADES[7]: drop copy counts', () => {
  const v7: BackupData = {
    binders: [{ id: 'b1', name: 'Kanto' }],
    pages: [{ id: 'p1', binder_id: 'b1', page_index: 0 }],
    slots: [
      { id: 's1', page_id: 'p1', slot_index: 0, card_id: 'c1', variant: 'normal', quantity: 1, condition: 'NM' },
      { id: 's2', page_id: 'p1', slot_index: 1, card_id: null, variant: null, quantity: 1, condition: null },
    ],
    collection: [{ card_id: 'c1', variant: 'normal', quantity_owned: 1, has_spares: 1 }],
    manualVariants: [{ card_id: 'c1', manual_variants: ['holofoil'] }],
    colourOverrides: [],
    settings: { placeMarksOwned: 'true' },
  };

  it('removes exactly quantity from slots and quantity_owned from collection', () => {
    expect(UPGRADES[7](v7)).toEqual({
      ...v7,
      slots: [
        { id: 's1', page_id: 'p1', slot_index: 0, card_id: 'c1', variant: 'normal', condition: 'NM' },
        { id: 's2', page_id: 'p1', slot_index: 1, card_id: null, variant: null, condition: null },
      ],
      collection: [{ card_id: 'c1', variant: 'normal', has_spares: 1 }],
    });
  });

  it('does not mutate its input', () => {
    const before = structuredClone(v7);
    UPGRADES[7](v7);
    expect(v7).toEqual(before);
  });
});

describe('UPGRADES[8]: template columns', () => {
  const v8: BackupData = {
    binders: [
      {
        id: 'b1',
        name: 'Kanto',
        layout: '3x3',
        sort_strategy: 'custom',
        visual_theme: null,
        variant_stacking: 0,
        created_at: 1,
        updated_at: 2,
      },
    ],
    pages: [{ id: 'p1', binder_id: 'b1', page_index: 0 }],
    slots: [
      { id: 's1', page_id: 'p1', slot_index: 0, card_id: 'c1', variant: 'normal', condition: 'NM' },
      { id: 's2', page_id: 'p1', slot_index: 1, card_id: null, variant: null, condition: null },
    ],
    collection: [{ card_id: 'c1', variant: 'normal', has_spares: 1 }],
    manualVariants: [],
    colourOverrides: [],
    settings: {},
  };

  it('adds exactly kind and template_scope to binders and dex_number and seen_card_id to slots', () => {
    expect(UPGRADES[8](v8)).toEqual({
      ...v8,
      binders: [{ ...v8.binders[0], kind: 'collection', template_scope: null }],
      slots: v8.slots.map((slot) => ({ ...slot, dex_number: null, seen_card_id: null })),
    });
  });

  it('does not mutate its input', () => {
    const before = structuredClone(v8);
    UPGRADES[8](v8);
    expect(v8).toEqual(before);
  });
});

describe('UPGRADES[9] (migration 0009)', () => {
  const binderRow = (id: string, sortStrategy: string) => ({
    id,
    name: id,
    layout: '3x3',
    kind: 'collection',
    template_scope: null,
    sort_strategy: sortStrategy,
    visual_theme: null,
    variant_stacking: 0,
    created_at: 1,
    updated_at: 2,
  });
  // A v9 file has no colourOverrides key at all.
  const v9 = {
    binders: [binderRow('b1', 'colour'), binderRow('b2', 'master-set')],
    pages: [],
    slots: [],
    collection: [],
    manualVariants: [],
    settings: {},
  } as unknown as BackupData;

  it('renames the colour sort, leaves others, and adds group_order and colourOverrides', () => {
    const upgraded = upgradeData(v9, 9);
    expect(upgraded.binders.map((b) => b.sort_strategy)).toEqual(['energy-type', 'master-set']);
    expect(upgraded.binders.every((b) => b.group_order === null)).toBe(true);
    expect(upgraded.colourOverrides).toEqual([]);
  });

  it('does not mutate its input', () => {
    const before = structuredClone(v9);
    upgradeData(v9, 9);
    expect(v9).toEqual(before);
  });
});

describe('UPGRADES[10]: 4x3 layout', () => {
  it('leaves backup data untouched (the migration only moves the schema version)', () => {
    expect(upgradeData(data, 10, 11)).toEqual(data);
  });
});

describe('UPGRADES[11]: flexible templates', () => {
  it('leaves backup data untouched (old artist scopes parse with no extras)', () => {
    expect(upgradeData(data, 11, 12)).toEqual(data);
  });
});
