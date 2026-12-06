import { CURRENT_SCHEMA_VERSION, MIN_SCHEMA_VERSION, type BackupData } from '../format';
import { UPGRADES, upgradeData } from '../upgrades';

const data: BackupData = {
  binders: [],
  pages: [],
  slots: [],
  collection: [],
  manualVariants: [],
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
    expect(Object.keys(UPGRADES).sort()).toEqual(expected);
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
