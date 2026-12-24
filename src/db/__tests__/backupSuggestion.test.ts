import { USER_SETTING_KEYS } from '../../lib/backup/format';
import { BACKUP_SUGGESTED_KEY } from '../../lib/settings';
import { getSetting } from '../appSettings';
import { takeBackupSuggestion } from '../backupSuggestion';
import { openTestDb, type TestDb } from './helpers/nodeSqliteDb';

let t: TestDb;
beforeEach(() => {
  t = openTestDb();
});
afterEach(() => {
  jest.restoreAllMocks();
  t.close();
});

describe('takeBackupSuggestion', () => {
  it('suggests a backup the first time only', async () => {
    expect(await takeBackupSuggestion(t.db)).toBe(true);
    expect(await takeBackupSuggestion(t.db)).toBe(false);
  });

  it('keeps the flag out of backups', async () => {
    expect(USER_SETTING_KEYS as readonly string[]).not.toContain(BACKUP_SUGGESTED_KEY);
  });

  it('stays quiet, without throwing, when the flag cannot be read', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    t.raw.exec('DROP TABLE app_settings');
    await expect(takeBackupSuggestion(t.db)).resolves.toBe(false);
  });

  it('still suggests when the flag cannot be saved', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    t.raw.exec(
      "CREATE TRIGGER refuse BEFORE INSERT ON app_settings BEGIN SELECT RAISE(ABORT, 'no'); END",
    );
    await expect(takeBackupSuggestion(t.db)).resolves.toBe(true);
    expect(await getSetting(t.db, BACKUP_SUGGESTED_KEY)).toBeNull();
  });
});
