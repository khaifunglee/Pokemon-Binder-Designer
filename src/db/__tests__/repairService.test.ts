import journal from '../../../drizzle/meta/_journal.json';
import { createBackup } from '../backupService';
import { repairStoredData } from '../repairService';
import { openTestDb, seedBinder, type TestDb } from './helpers/nodeSqliteDb';

let mockTestDb: TestDb;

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
  makeDirectoryAsync: jest.fn(),
  writeAsStringAsync: jest.fn(),
}));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }));

// A right-to-left override, as a name pasted before names were cleaned could hold.
const BAD_NAME = 'Main\u202E';

beforeEach(() => {
  mockTestDb = openTestDb();
  const { raw } = mockTestDb;
  // createBackup reads the schema version from drizzle's bookkeeping table.
  raw.exec('CREATE TABLE __drizzle_migrations (id INTEGER PRIMARY KEY, hash TEXT, created_at NUMERIC)');
  const applied = raw.prepare('INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)');
  for (const entry of journal.entries) applied.run(entry.tag, entry.when);
});
afterEach(() => mockTestDb.close());

function addBinder(id: string, name: string): void {
  seedBinder(mockTestDb.raw, id, 1, false);
  mockTestDb.raw.prepare('UPDATE binders SET name = ?, updated_at = 5000 WHERE id = ?').run(name, id);
}

const binderRows = () =>
  mockTestDb.raw
    .prepare('SELECT * FROM binders ORDER BY id')
    .all()
    .map((row) => ({ ...(row as { id: string; name: string; updated_at: number }) }));

describe('repairStoredData', () => {
  it('unblocks a backup that a bad stored name was blocking', async () => {
    addBinder('b1', BAD_NAME);
    await expect(createBackup('manual')).rejects.toThrow('binders: name invalid');

    expect(repairStoredData(mockTestDb.db)).toEqual({ namesCleaned: 1 });

    await expect(createBackup('manual')).resolves.toMatch(/-manual\.json$/);
    expect(binderRows()[0].name).toBe('Main');
  });

  it('does not move updated_at when it renames', () => {
    addBinder('b1', BAD_NAME);
    repairStoredData(mockTestDb.db);
    expect(binderRows()[0].updated_at).toBe(5000);
  });

  it('leaves clean data untouched', () => {
    addBinder('b1', 'Main');
    addBinder('b2', '  Spaced name  ');
    const before = binderRows();

    expect(repairStoredData(mockTestDb.db)).toEqual({ namesCleaned: 0 });
    expect(binderRows()).toEqual(before);
  });
});
