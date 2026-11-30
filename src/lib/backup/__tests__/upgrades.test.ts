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
