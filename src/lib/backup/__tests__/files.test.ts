import {
  backupFileName,
  parseBackupFileName,
  selectForDeletion,
} from '../files';

const nameAt = (day: number, reason: 'manual' | 'pre-restore' | 'pre-update' = 'manual') =>
  backupFileName(new Date(Date.UTC(2026, 10, day, 14, 3, 5)), reason);

describe('backup file names', () => {
  it('builds the documented name', () => {
    expect(backupFileName(new Date('2026-11-25T14:03:05.000Z'), 'manual')).toBe(
      'pokebinder-backup-2026-11-25T14-03-05.000Z-manual.json',
    );
  });

  it('round-trips a name', () => {
    const createdAt = new Date('2026-11-25T14:03:05.000Z');
    for (const reason of ['manual', 'pre-restore', 'pre-update'] as const) {
      const parsed = parseBackupFileName(backupFileName(createdAt, reason));
      expect(parsed?.reason).toBe(reason);
      expect(parsed?.createdAt.toISOString()).toBe(createdAt.toISOString());
    }
  });

  it('rejects foreign names', () => {
    expect(parseBackupFileName('notes.json')).toBeNull();
    expect(parseBackupFileName('pokebinder-backup-garbage.json')).toBeNull();
    expect(
      parseBackupFileName('pokebinder-backup-2026-11-25T14-03-05.000Z-weekly.json'),
    ).toBeNull();
    expect(
      parseBackupFileName('pokebinder-backup-2026-13-45T14-03-05.000Z-manual.json'),
    ).toBeNull();
  });
});

describe('selectForDeletion', () => {
  it('keeps the 5 newest', () => {
    const names = [1, 2, 3, 4, 5, 6, 7].map((day) => nameAt(day));
    expect(selectForDeletion(names)).toEqual([nameAt(2), nameAt(1)]);
  });

  it('never deletes junk', () => {
    const names = [1, 2, 3, 4, 5, 6].map((day) => nameAt(day));
    const result = selectForDeletion([...names, 'notes.json', 'pokebinder-backup-x.json']);
    expect(result).toEqual([nameAt(1)]);
  });

  it('protects the restore source even when it is the oldest of 6', () => {
    const names = [1, 2, 3, 4, 5, 6].map((day) => nameAt(day));
    expect(selectForDeletion(names, 5, nameAt(1))).toEqual([nameAt(2)]);
  });

  it('deletes nothing with fewer than 5', () => {
    expect(selectForDeletion([1, 2, 3].map((day) => nameAt(day)))).toEqual([]);
  });
});
