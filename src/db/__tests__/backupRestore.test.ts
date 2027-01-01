import * as FileSystem from 'expo-file-system/legacy';

import journal from '../../../drizzle/meta/_journal.json';
import type { RestoreData } from '../../lib/backup/validate';
import { UserFacingError } from '../../lib/userFacingError';
import { readBackupText, restoreBackup } from '../backupService';

jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///app/Documents/',
  getInfoAsync: jest.fn(),
  readAsStringAsync: jest.fn(),
  makeDirectoryAsync: jest.fn(),
  writeAsStringAsync: jest.fn(),
}));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }));

// A stored binder the backup validator refuses (a layout the app never writes), so the
// pre-restore backup's self-check fails before restore touches anything.
const mockBadBinder = {
  id: 'b1',
  name: 'Main',
  layout: '9x9',
  kind: 'collection',
  template_scope: null,
  sort_strategy: 'custom',
  visual_theme: null,
  variant_stacking: 0,
  group_order: null,
  created_at: 1_700_000_000_000,
  updated_at: 1_700_000_000_000,
};
const mockLastMigrationWhen = journal.entries[journal.entries.length - 1].when;

jest.mock('../client', () => ({
  db: {
    transaction: jest.fn(() => {
      throw new Error('restore must not write after a failed pre-restore backup');
    }),
  },
  sqlite: {
    getFirstSync: (sql: string) => {
      if (sql.includes('FROM binders')) return { found: 1 };
      if (sql.includes('sqlite_master')) return { name: '__drizzle_migrations' };
      if (sql.includes('__drizzle_migrations')) return { created_at: mockLastMigrationWhen };
      return null;
    },
    getAllSync: (sql: string) => (sql === 'SELECT * FROM binders' ? [mockBadBinder] : []),
  },
}));

const getInfoAsync = FileSystem.getInfoAsync as jest.Mock;
const readAsStringAsync = FileSystem.readAsStringAsync as jest.Mock;

const EMPTY_RESTORE: RestoreData = {
  binders: [],
  pages: [],
  slots: [],
  collection: [],
  manualVariants: [],
  colourOverrides: [],
  settings: [],
  sets: [],
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('readBackupText', () => {
  it('refuses a file over 20 MB on disk without reading it', async () => {
    getInfoAsync.mockResolvedValue({ exists: true, size: 20 * 1024 * 1024 + 1 });
    await expect(readBackupText('file:///big.json')).rejects.toThrow(
      new UserFacingError('This file is too large to be a Grail Pages backup.'),
    );
    expect(readAsStringAsync).not.toHaveBeenCalled();
  });

  it('reads a file of exactly 20 MB', async () => {
    getInfoAsync.mockResolvedValue({ exists: true, size: 20 * 1024 * 1024 });
    readAsStringAsync.mockResolvedValue('{}');
    await expect(readBackupText('file:///ok.json')).resolves.toBe('{}');
  });
});

describe('restoreBackup', () => {
  it("rethrows the pre-restore backup's readable reason unchanged and writes nothing", async () => {
    const failure = await restoreBackup(EMPTY_RESTORE, {}).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(UserFacingError);
    expect((failure as Error).message).toBe(
      "Couldn't create a backup that can be restored: This backup is damaged: binders: layout invalid.",
    );
    expect(FileSystem.writeAsStringAsync).not.toHaveBeenCalled();
  });
});
