import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

import journal from '../../../drizzle/meta/_journal.json';
import { backupFileName, parseBackupFileName } from '../../lib/backup/files';
import { CURRENT_SCHEMA_VERSION, USER_SETTING_KEYS, type BackupReason } from '../../lib/backup/format';
import { parseBackup, NOT_A_BACKUP, type RestoreData } from '../../lib/backup/validate';
import { UserFacingError } from '../../lib/userFacingError';
import {
  createBackup,
  deleteBackup,
  hasUserData,
  listBackups,
  readAppliedSchemaVersion,
  readBackupText,
  restoreBackup,
  shareBackup,
} from '../backupService';
import {
  fillSlot,
  openTestDb,
  own,
  seedBinder,
  seedCards,
  setSettingRaw,
  type TestDb,
} from './helpers/nodeSqliteDb';

const BACKUP_DIR = 'file:///app/Documents/backups/';

let mockTestDb: TestDb;
const mockFiles = new Map<string, string>();
const mockDirs = new Set<string>();

jest.mock('../client', () => ({
  get db() {
    return mockTestDb.db;
  },
  sqlite: {
    getFirstSync: (sql: string) => mockTestDb.raw.prepare(sql).get() ?? null,
    getAllSync: (sql: string, params: string[] = []) =>
      mockTestDb.raw
        .prepare(sql)
        .all(...params)
        .map((row) => ({ ...(row as object) })),
  },
}));

jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///app/Documents/',
  getInfoAsync: jest.fn(async (uri: string) => {
    const text = mockFiles.get(uri);
    if (text !== undefined) return { exists: true, size: Buffer.byteLength(text) };
    return { exists: mockDirs.has(uri) };
  }),
  readAsStringAsync: jest.fn(async (uri: string) => mockFiles.get(uri)),
  writeAsStringAsync: jest.fn(async (uri: string, text: string) => {
    mockFiles.set(uri, text);
  }),
  makeDirectoryAsync: jest.fn(async (uri: string) => {
    mockDirs.add(uri);
  }),
  readDirectoryAsync: jest.fn(async (uri: string) => {
    // Like the device, listing a folder that was never made is an error.
    if (!mockDirs.has(uri)) throw new Error('no such folder');
    return [...mockFiles.keys()].filter((key) => key.startsWith(uri)).map((key) => key.slice(uri.length));
  }),
  deleteAsync: jest.fn(async (uri: string) => {
    mockFiles.delete(uri);
  }),
}));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }));

const START = Date.parse('2026-12-01T00:00:00.000Z');
const atDay = (day: number) => jest.setSystemTime(START + day * 86_400_000);
const fileNameAt = (day: number, reason: BackupReason) =>
  backupFileName(new Date(START + day * 86_400_000), reason);

// Only Date is faked: file names and their order come from the clock.
beforeAll(() =>
  jest.useFakeTimers({
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
    ],
  }),
);
afterAll(() => jest.useRealTimers());

const CARDS = [
  { id: 'c1', variants: ['normal', 'holofoil'] },
  { id: 'c2', variants: ['normal', 'holofoil'] },
  { id: 'c3', variants: ['normal', 'holofoil'] },
];

function openSeededCatalogue(cards = CARDS): TestDb {
  const t = openTestDb();
  seedCards(t.raw, cards);
  t.raw.prepare('UPDATE cards SET flag_variants = variants').run();
  // openTestDb runs the SQL files directly, so drizzle's bookkeeping table is made here.
  t.raw.exec('CREATE TABLE __drizzle_migrations (id INTEGER PRIMARY KEY, hash TEXT, created_at NUMERIC)');
  markMigrated(t, journal.entries.length);
  return t;
}

function markMigrated(t: TestDb, count: number): void {
  t.raw.exec('DELETE FROM __drizzle_migrations');
  const insert = t.raw.prepare('INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)');
  for (const entry of journal.entries.slice(0, count)) insert.run(entry.tag, entry.when);
}

/** User data touching every backed-up table and column. */
function seedDataX(t: TestDb): void {
  const { raw } = t;
  seedBinder(raw, 'x', 2, true);
  raw
    .prepare('UPDATE binders SET name = ?, visual_theme = ?, group_order = ?, created_at = 1000, updated_at = 2000')
    .run('Main', JSON.stringify({ accentColor: '#112233' }), JSON.stringify({ rarity: ['rare', 'common'] }));
  fillSlot(raw, 'x-p0-s0', 'c1', 'holofoil');
  fillSlot(raw, 'x-p1-s3', 'c2', 'normal');
  raw.prepare("UPDATE slots SET condition = 'NM' WHERE id = 'x-p0-s0'").run();
  own(raw, 'c1', 'holofoil', true);
  own(raw, 'c2', 'normal');
  raw.prepare(`UPDATE cards SET manual_variants = '["reverseHolofoil"]' WHERE id = 'c1'`).run();
  raw.prepare("UPDATE cards SET colour_override = 'blue' WHERE id = 'c2'").run();
  setSettingRaw(raw, 'displayCurrency', 'EUR');
  setSettingRaw(raw, 'placeMarksOwned', 'false');
  setSettingRaw(raw, 'showVariantBadges', 'true');
}

/** Replaces X with data that differs in every place restore writes. */
function replaceWithDataY(t: TestDb): void {
  const { raw } = t;
  raw.exec('DELETE FROM slots; DELETE FROM pages; DELETE FROM binders; DELETE FROM collection;');
  raw.exec("UPDATE cards SET manual_variants = '[]', colour_override = NULL;");
  seedBinder(raw, 'y', 1, false);
  fillSlot(raw, 'y-p0-s8', 'c3', 'normal');
  own(raw, 'c3', 'normal');
  raw.prepare(`UPDATE cards SET manual_variants = '["unlimited"]' WHERE id = 'c3'`).run();
  raw.prepare("UPDATE cards SET colour_override = 'red' WHERE id = 'c3'").run();
  setSettingRaw(raw, 'displayCurrency', 'GBP');
  setSettingRaw(raw, 'placeMarksOwned', 'true');
  setSettingRaw(raw, 'showVariantBadges', 'false');
}

function dump(t: TestDb) {
  const all = (sql: string, ...params: string[]) =>
    t.raw
      .prepare(sql)
      .all(...params)
      .map((row) => ({ ...(row as object) }));
  return {
    binders: all('SELECT * FROM binders ORDER BY id'),
    pages: all('SELECT * FROM pages ORDER BY id'),
    slots: all('SELECT * FROM slots ORDER BY id'),
    collection: all('SELECT * FROM collection ORDER BY card_id, variant'),
    cards: all('SELECT id, manual_variants, colour_override FROM cards ORDER BY id'),
    settings: all(
      `SELECT key, value FROM app_settings WHERE key IN (${USER_SETTING_KEYS.map(() => '?').join(',')}) ORDER BY key`,
      ...USER_SETTING_KEYS,
    ),
  };
}

async function loadRestore(fileName: string): Promise<RestoreData> {
  const parsed = parseBackup(await readBackupText(BACKUP_DIR + fileName));
  if (!parsed.ok) throw new Error(`backup rejected: ${parsed.reason}`);
  return parsed.restore;
}

const storedNames = () =>
  [...mockFiles.keys()]
    .filter((uri) => uri.startsWith(BACKUP_DIR))
    .map((uri) => uri.slice(BACKUP_DIR.length))
    .sort();

beforeEach(() => {
  mockFiles.clear();
  mockDirs.clear();
  mockTestDb = openSeededCatalogue();
  atDay(0);
});
afterEach(() => {
  mockTestDb.close();
  jest.restoreAllMocks();
});

describe('restoreBackup', () => {
  /** Backs up X, moves the device on to Y, and returns what restoring X needs. */
  async function backUpXThenHoldY() {
    seedDataX(mockTestDb);
    const fileName = await createBackup('manual');
    const x = dump(mockTestDb);
    replaceWithDataY(mockTestDb);
    const y = dump(mockTestDb);
    atDay(1);
    return { fileName, x, y, restore: await loadRestore(fileName) };
  }

  it('leaves the device holding exactly what the file holds', async () => {
    const { fileName, x, restore } = await backUpXThenHoldY();
    const outcome = await restoreBackup(restore, { sourceFileName: fileName });
    expect(dump(mockTestDb)).toEqual(x);
    expect(outcome.missing).toEqual({ cardCount: 0, setNames: [] });
  });

  it('can be undone exactly from the pre-restore file', async () => {
    const { fileName, y, restore } = await backUpXThenHoldY();
    const { preRestoreFile } = await restoreBackup(restore, { sourceFileName: fileName });
    expect(parseBackupFileName(preRestoreFile ?? '')?.reason).toBe('pre-restore');

    atDay(2);
    await restoreBackup(await loadRestore(preRestoreFile as string), {});
    expect(dump(mockTestDb)).toEqual(y);
  });

  it('changes no user table when a write fails part way, and keeps the pre-restore file', async () => {
    const { fileName, y, restore } = await backUpXThenHoldY();
    // Settings are written last, so every table has already been replaced by then.
    mockTestDb.raw.exec(
      `CREATE TRIGGER fail_settings BEFORE INSERT ON app_settings
       BEGIN SELECT RAISE(ABORT, 'injected failure'); END;`,
    );

    await expect(restoreBackup(restore, { sourceFileName: fileName })).rejects.toThrow(/injected failure/);
    expect(dump(mockTestDb)).toEqual(y);
    expect(storedNames()).toContain(fileNameAt(1, 'pre-restore'));
    expect((await loadRestore(fileNameAt(1, 'pre-restore'))).binders.map((b) => b.id)).toEqual(['y']);
  });

  it('stops before changing any table when the pre-restore file cannot be written', async () => {
    const { fileName, y, restore } = await backUpXThenHoldY();
    jest.mocked(FileSystem.writeAsStringAsync).mockRejectedValueOnce(new Error('disk full'));

    await expect(restoreBackup(restore, { sourceFileName: fileName })).rejects.toThrow('disk full');
    expect(dump(mockTestDb)).toEqual(y);
    expect(storedNames()).toEqual([fileName]);
  });

  it('writes no pre-restore file on an empty device', async () => {
    seedDataX(mockTestDb);
    const fileName = await createBackup('manual');
    const x = dump(mockTestDb);
    const restore = await loadRestore(fileName);
    mockTestDb.close();
    mockTestDb = openSeededCatalogue();
    atDay(1);

    const outcome = await restoreBackup(restore, {});
    expect(outcome.preRestoreFile).toBeNull();
    expect(storedNames()).toEqual([fileName]);
    expect(dump(mockTestDb)).toEqual(x);
  });

  it('still succeeds when clearing out old files fails', async () => {
    seedDataX(mockTestDb);
    for (let day = 0; day < 6; day++) {
      atDay(day);
      await createBackup('manual');
    }
    const x = dump(mockTestDb);
    const fileName = fileNameAt(5, 'manual');
    const restore = await loadRestore(fileName);
    replaceWithDataY(mockTestDb);
    atDay(6);
    jest.mocked(FileSystem.deleteAsync).mockRejectedValueOnce(new Error('cannot delete'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const outcome = await restoreBackup(restore, { sourceFileName: fileName });
    expect(outcome.preRestoreFile).toBe(fileNameAt(6, 'pre-restore'));
    expect(dump(mockTestDb)).toEqual(x);
    expect(warn).toHaveBeenCalledWith('Backup pruning after restore failed', expect.anything());
  });

  it('keeps the file being restored, even as the oldest of seven', async () => {
    seedDataX(mockTestDb);
    for (let day = 0; day < 6; day++) {
      atDay(day);
      await createBackup('manual');
    }
    const fileName = fileNameAt(0, 'manual');
    const contents = mockFiles.get(BACKUP_DIR + fileName);
    const restore = await loadRestore(fileName);
    atDay(6);

    await restoreBackup(restore, { sourceFileName: fileName });
    expect(mockFiles.get(BACKUP_DIR + fileName)).toBe(contents);
    expect(storedNames()).toEqual(
      [
        fileName,
        fileNameAt(3, 'manual'),
        fileNameAt(4, 'manual'),
        fileNameAt(5, 'manual'),
        fileNameAt(6, 'pre-restore'),
      ].sort(),
    );
  });

  it("reports cards this catalogue lacks under this device's set name and restores the rest", async () => {
    seedDataX(mockTestDb);
    const restore = await loadRestore(await createBackup('manual'));
    mockTestDb.close();
    mockTestDb = openSeededCatalogue(CARDS.filter((card) => card.id !== 'c2'));
    mockTestDb.raw.exec("UPDATE sets SET name = 'Name On This Device'");

    const { missing } = await restoreBackup(restore, {});
    expect(missing).toEqual({ cardCount: 1, setNames: ['Name On This Device'] });
    const { collection, slots } = dump(mockTestDb);
    expect(collection).toEqual([{ card_id: 'c1', variant: 'holofoil', has_spares: 1 }]);
    expect(slots).toHaveLength(18);
    expect(slots).toContainEqual(expect.objectContaining({ id: 'x-p0-s0', card_id: 'c1' }));
    expect(slots).toContainEqual(expect.objectContaining({ id: 'x-p1-s3', card_id: null, variant: null }));
  });
});

describe('listBackups', () => {
  it('lists newest first with what each file holds', async () => {
    seedDataX(mockTestDb);
    atDay(2);
    await createBackup('manual');
    atDay(0);
    await createBackup('pre-update');
    atDay(1);
    await createBackup('pre-restore');

    const summary = { binders: 1, cards: 2 };
    expect(await listBackups()).toEqual([
      { fileName: fileNameAt(2, 'manual'), createdAt: new Date(START + 2 * 86_400_000), reason: 'manual', summary },
      { fileName: fileNameAt(1, 'pre-restore'), createdAt: new Date(START + 86_400_000), reason: 'pre-restore', summary },
      { fileName: fileNameAt(0, 'pre-update'), createdAt: new Date(START), reason: 'pre-update', summary },
    ]);
  });

  it('lists a damaged file with no summary', async () => {
    seedDataX(mockTestDb);
    await createBackup('manual');
    mockFiles.set(BACKUP_DIR + fileNameAt(1, 'manual'), '{ cut off');

    expect((await listBackups()).map((item) => item.summary)).toEqual([null, { binders: 1, cards: 2 }]);
  });

  it('lists a backup from before the app was renamed, in date order with new ones', async () => {
    seedDataX(mockTestDb);
    const newName = await createBackup('manual');
    const oldName = fileNameAt(1, 'manual').replace('grail-pages', 'pokebinder');
    mockFiles.set(BACKUP_DIR + oldName, mockFiles.get(BACKUP_DIR + newName)!);

    const list = await listBackups();

    expect(oldName).toMatch(/^pokebinder-backup-/);
    expect(list.map((item) => item.fileName)).toEqual([oldName, newName]);
    expect(list[0].summary).toEqual({ binders: 1, cards: 2 });
  });

  it('ignores files the app did not name', async () => {
    mockDirs.add(BACKUP_DIR);
    mockFiles.set(BACKUP_DIR + 'notes.txt', 'x');
    mockFiles.set(BACKUP_DIR + 'pokebinder.db', 'x');

    expect(await listBackups()).toEqual([]);
  });

  it('is empty when there is no backup folder', async () => {
    expect(await listBackups()).toEqual([]);
  });
});

describe('deleting and sharing a backup', () => {
  const FOREIGN_NAMES = [
    '../pokebinder.db',
    'notes.txt',
    'grail-pages-backup-../../pokebinder.db-manual.json',
    'pokebinder-backup-../../pokebinder.db-manual.json',
    `../${backupFileName(new Date(START), 'manual')}`,
  ];

  it('deletes only the named backup', async () => {
    seedDataX(mockTestDb);
    await createBackup('manual');
    atDay(1);
    await createBackup('manual');

    await deleteBackup(fileNameAt(0, 'manual'));
    expect(storedNames()).toEqual([fileNameAt(1, 'manual')]);
  });

  it('shares the named backup file', async () => {
    const fileName = fileNameAt(0, 'manual');
    await shareBackup(fileName);
    expect(Sharing.shareAsync).toHaveBeenCalledWith(BACKUP_DIR + fileName, expect.anything());
  });

  it.each(FOREIGN_NAMES)('refuses to delete %s', async (name) => {
    await expect(deleteBackup(name)).rejects.toThrow('Not a backup file name');
    expect(FileSystem.deleteAsync).not.toHaveBeenCalled();
  });

  it.each(FOREIGN_NAMES)('refuses to share %s', async (name) => {
    await expect(shareBackup(name)).rejects.toThrow('Not a backup file name');
    expect(Sharing.shareAsync).not.toHaveBeenCalled();
  });
});

describe('readAppliedSchemaVersion', () => {
  it('is null when there is no migrations table', () => {
    mockTestDb.raw.exec('DROP TABLE __drizzle_migrations');
    expect(readAppliedSchemaVersion()).toBeNull();
  });

  it('is null when no migration has been applied', () => {
    markMigrated(mockTestDb, 0);
    expect(readAppliedSchemaVersion()).toBeNull();
  });

  it('counts only the applied migrations on a database that is behind', () => {
    markMigrated(mockTestDb, CURRENT_SCHEMA_VERSION - 3);
    expect(readAppliedSchemaVersion()).toBe(CURRENT_SCHEMA_VERSION - 3);
  });
});

describe('hasUserData', () => {
  it('is false with a catalogue and settings only', () => {
    setSettingRaw(mockTestDb.raw, 'displayCurrency', 'EUR');
    expect(hasUserData()).toBe(false);
  });

  it('is true with only a binder', () => {
    seedBinder(mockTestDb.raw, 'b1', 0, false);
    expect(hasUserData()).toBe(true);
  });

  it('is true with only an owned card', () => {
    own(mockTestDb.raw, 'c1', 'normal');
    expect(hasUserData()).toBe(true);
  });
});

describe('readBackupText errors', () => {
  it('says so when the file is missing', async () => {
    await expect(readBackupText('file:///gone.json')).rejects.toThrow(
      new UserFacingError('Backup file not found.'),
    );
  });

  it('calls a file that cannot be read as text not a backup', async () => {
    mockFiles.set('file:///picture.json', 'bytes');
    // What iOS does when the bytes are not UTF-8.
    jest.mocked(FileSystem.readAsStringAsync).mockRejectedValueOnce(new Error('not UTF-8'));
    jest.spyOn(console, 'warn').mockImplementation(() => {});

    await expect(readBackupText('file:///picture.json')).rejects.toThrow(new UserFacingError(NOT_A_BACKUP));
  });
});
