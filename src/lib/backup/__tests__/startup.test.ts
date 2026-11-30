import { shouldBackUpBeforeMigrate } from '../startup';

const MIN = 6;
const CURRENT = 8;

describe('shouldBackUpBeforeMigrate', () => {
  it('skips a fresh install (no applied version)', () => {
    expect(shouldBackUpBeforeMigrate(null, CURRENT, MIN, true)).toBe(false);
  });

  it('skips when the schema is already current', () => {
    expect(shouldBackUpBeforeMigrate(CURRENT, CURRENT, MIN, true)).toBe(false);
  });

  it('skips a schema too old to back up', () => {
    expect(shouldBackUpBeforeMigrate(MIN - 1, CURRENT, MIN, true)).toBe(false);
  });

  it('backs up a supported, outdated schema with user data', () => {
    expect(shouldBackUpBeforeMigrate(MIN, CURRENT, MIN, true)).toBe(true);
    expect(shouldBackUpBeforeMigrate(CURRENT - 1, CURRENT, MIN, true)).toBe(true);
  });

  it('skips when there is no user data', () => {
    expect(shouldBackUpBeforeMigrate(MIN, CURRENT, MIN, false)).toBe(false);
  });

  it('skips a schema newer than the app (downgrade)', () => {
    expect(shouldBackUpBeforeMigrate(CURRENT + 1, CURRENT, MIN, true)).toBe(false);
  });

  it('skips the newest outdated schema when there is no user data', () => {
    expect(shouldBackUpBeforeMigrate(CURRENT - 1, CURRENT, MIN, false)).toBe(false);
  });

  it('skips version 0 (no migrations applied yet)', () => {
    expect(shouldBackUpBeforeMigrate(0, CURRENT, MIN, true)).toBe(false);
  });

  it('backs up when min and current - 1 coincide', () => {
    expect(shouldBackUpBeforeMigrate(MIN, MIN + 1, MIN, true)).toBe(true);
  });

  it('skips when min equals current and the schema is current', () => {
    expect(shouldBackUpBeforeMigrate(MIN, MIN, MIN, true)).toBe(false);
  });
});
