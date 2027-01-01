import {
  backupFileName,
  parseBackupFileName,
  selectForDeletion,
} from '../files';

const nameAt = (day: number, reason: 'manual' | 'pre-restore' | 'pre-update' = 'manual') =>
  backupFileName(new Date(Date.UTC(2026, 10, day, 14, 3, 5)), reason);
/** The same backup as the app named it before it was called Grail Pages. */
const oldNameAt = (day: number, reason: 'manual' | 'pre-restore' | 'pre-update' = 'manual') =>
  `pokebinder-backup-2026-11-${String(day).padStart(2, '0')}T14-03-05.000Z-${reason}.json`;

describe('backup file names', () => {
  it('builds the documented name', () => {
    expect(backupFileName(new Date('2026-11-25T14:03:05.000Z'), 'manual')).toBe(
      'grail-pages-backup-2026-11-25T14-03-05.000Z-manual.json',
    );
  });

  it.each(['manual', 'pre-restore', 'pre-update'] as const)('still reads the old name of a %s backup', (reason) => {
    expect(parseBackupFileName(oldNameAt(25, reason))).toEqual({
      createdAt: new Date('2026-11-25T14:03:05.000Z'),
      reason,
    });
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
    expect(parseBackupFileName('other-backup-2026-11-25T14-03-05.000Z-manual.json')).toBeNull();
  });

  it.each(['grail-pages', 'pokebinder'])('rejects malformed %s names', (app) => {
    expect(parseBackupFileName(`${app}-backup-garbage.json`)).toBeNull();
    expect(parseBackupFileName(`${app}-backup-2026-11-25T14-03-05.000Z-weekly.json`)).toBeNull();
    expect(parseBackupFileName(`${app}-backup-2026-13-45T14-03-05.000Z-manual.json`)).toBeNull();
  });
});

describe('selectForDeletion', () => {
  it('keeps the 5 newest', () => {
    const names = [1, 2, 3, 4, 5, 6, 7].map((day) => nameAt(day));
    expect(selectForDeletion(names)).toEqual([nameAt(2), nameAt(1)]);
  });

  it('never deletes junk', () => {
    const names = [1, 2, 3, 4, 5, 6].map((day) => nameAt(day));
    const result = selectForDeletion([...names, 'notes.json', 'grail-pages-backup-x.json', 'pokebinder-backup-x.json']);
    expect(result).toEqual([nameAt(1)]);
  });

  it('protects the restore source even when it is the oldest of 6', () => {
    const names = [1, 2, 3, 4, 5, 6].map((day) => nameAt(day));
    expect(selectForDeletion(names, 5, nameAt(1))).toEqual([nameAt(2)]);
  });

  it('keeps the newest pre-update backup on top of the 5, however many restores follow', () => {
    const names = [
      nameAt(1, 'pre-update'),
      ...[2, 3, 4, 5, 6].map((day) => nameAt(day, 'pre-restore')),
    ];
    expect(selectForDeletion(names)).toEqual([]);
  });

  it('keeps only the newest pre-update backup extra; older ones prune normally', () => {
    const names = [
      nameAt(1, 'pre-update'),
      nameAt(2, 'pre-update'),
      ...[3, 4, 5, 6, 7].map((day) => nameAt(day, 'pre-restore')),
    ];
    expect(selectForDeletion(names)).toEqual([nameAt(1, 'pre-update')]);
  });

  it('counts a recent pre-update backup as one of the 5 when it is among the newest', () => {
    const names = [
      ...[1, 2, 3, 4, 5].map((day) => nameAt(day)),
      nameAt(6, 'pre-update'),
    ];
    expect(selectForDeletion(names)).toEqual([nameAt(1)]);
  });

  it('keeps the newest manual backup on top of the 5, however many automatic ones follow', () => {
    const names = [
      nameAt(1),
      nameAt(2),
      ...[3, 4, 5, 6, 7].map((day) => nameAt(day, 'pre-restore')),
    ];
    // Day 2 is the newest manual one; day 1 prunes normally.
    expect(selectForDeletion(names)).toEqual([nameAt(1)]);
  });

  it('keeps both the newest manual and the newest pre-update backup on top of the 5', () => {
    const names = [
      nameAt(1, 'pre-update'),
      nameAt(2),
      ...[3, 4, 5, 6, 7].map((day) => nameAt(day, 'pre-restore')),
    ];
    expect(selectForDeletion(names)).toEqual([]);
  });

  it('deletes nothing with fewer than 5', () => {
    expect(selectForDeletion([1, 2, 3].map((day) => nameAt(day)))).toEqual([]);
  });
});

describe('selectForDeletion with old and new names in one folder', () => {
  it('keeps the newest by date, whichever name they have', () => {
    // The old names have the later dates here, so ordering by name would get this wrong.
    const names = [nameAt(1), nameAt(2), nameAt(3), ...[4, 5, 6, 7].map((day) => oldNameAt(day))];
    expect(selectForDeletion(names)).toEqual([nameAt(2), nameAt(1)]);
  });

  it('keeps the newest manual and pre-update backups when they have old names', () => {
    const names = [
      oldNameAt(1, 'pre-update'),
      oldNameAt(2),
      ...[3, 4, 5, 6, 7].map((day) => nameAt(day, 'pre-restore')),
    ];
    expect(selectForDeletion(names)).toEqual([]);
  });

  it('protects a restore source that has an old name', () => {
    const names = [oldNameAt(1), ...[2, 3, 4, 5, 6].map((day) => nameAt(day))];
    expect(selectForDeletion(names, 5, oldNameAt(1))).toEqual([nameAt(2)]);
  });
});

describe('selectForDeletion with a protected file', () => {
  const sevenDays = [1, 2, 3, 4, 5, 6, 7].map((day) => nameAt(day));

  it('counts a protected newest file as one of the kept', () => {
    expect(selectForDeletion(sevenDays, 5, nameAt(7))).toEqual([nameAt(2), nameAt(1)]);
  });

  it('counts a protected file in the middle as one of the kept', () => {
    expect(selectForDeletion(sevenDays, 5, nameAt(4))).toEqual([nameAt(2), nameAt(1)]);
  });

  it('keeps the oldest when it is protected and prunes the next oldest instead', () => {
    expect(selectForDeletion(sevenDays, 5, nameAt(1))).toEqual([nameAt(3), nameAt(2)]);
  });

  it('prunes normally when the protected name is not in the list', () => {
    expect(selectForDeletion(sevenDays, 5, nameAt(20))).toEqual([nameAt(2), nameAt(1)]);
  });

  it('prunes normally when the protected name is junk, and never deletes the junk', () => {
    const result = selectForDeletion([...sevenDays, 'notes.json'], 5, 'notes.json');
    expect(result).toEqual([nameAt(2), nameAt(1)]);
  });

  it('prunes normally when the protected name is an empty string', () => {
    expect(selectForDeletion(sevenDays, 5, '')).toEqual([nameAt(2), nameAt(1)]);
  });

  it('with keep = 1 keeps only the protected file and the newest manual backup', () => {
    expect(selectForDeletion(sevenDays, 1, nameAt(4))).toEqual(
      [6, 5, 3, 2, 1].map((day) => nameAt(day)),
    );
  });

  it('with keep = 0 still never returns the protected file', () => {
    expect(selectForDeletion(sevenDays, 0, nameAt(4))).toEqual(
      [6, 5, 3, 2, 1].map((day) => nameAt(day)),
    );
  });

  it('with keep = 0 and nothing protected deletes every backup but the newest manual, and no junk', () => {
    expect(selectForDeletion([...sevenDays, 'notes.json'], 0)).toEqual(
      [6, 5, 4, 3, 2, 1].map((day) => nameAt(day)),
    );
  });

  it('orders by the time in the name, not by list order or reason', () => {
    // No pre-update file here: the newest one is always kept (see selectForDeletion).
    const shuffled = [nameAt(3, 'manual'), nameAt(7), nameAt(1, 'pre-restore'), nameAt(5)];
    expect(selectForDeletion(shuffled, 2)).toEqual([nameAt(3, 'manual'), nameAt(1, 'pre-restore')]);
  });

  it('deletes nothing when exactly 5 exist', () => {
    expect(selectForDeletion(sevenDays.slice(0, 5))).toEqual([]);
  });
});

describe('parseBackupFileName rejects names that could escape the backup folder', () => {
  // Deletion and restore look files up by these names, so anything that is not
  // exactly a name the app writes must not parse.
  const HOSTILE_NAMES = [
    '../grail-pages-backup-2026-11-25T14-03-05.000Z-manual.json',
    'sub/grail-pages-backup-2026-11-25T14-03-05.000Z-manual.json',
    'grail-pages-backup-../../etc/passwd-manual.json',
    'grail-pages-backup-2026-11-25T14-03-05.000Z/../x-manual.json',
    'grail-pages-backup-2026-11-25T14-03-05.000Z-manual.json.json',
    'grail-pages-backup-2026-11-25T14-03-05.000Z-manual.json\u0000.txt',
    'grail-pages-backup-2026-11-25T14-03-05.000Z-manual.JSON',
    ' grail-pages-backup-2026-11-25T14-03-05.000Z-manual.json',
    'grail-pages-backup-2026-11-25T14-03-05.000Z-manual.json ',
    'grail-pages-backup-2026-11-25T14:03:05.000Z-manual.json',
    'grail-pages-backup-2026-11-25T14-03-05Z-manual.json',
    'grail-pages-backup-2026-02-30T14-03-05.000Z-manual.json',
    'grail-pages-backup-2026-11-25T24-00-00.000Z-manual.json',
    'grail-pages-backup-2026-11-25T14-03-05.000Z-.json',
    '',
  ];

  it.each(HOSTILE_NAMES)('rejects %j', (name) => {
    expect(parseBackupFileName(name)).toBeNull();
  });

  it.each(HOSTILE_NAMES.map((name) => name.replace('grail-pages', 'pokebinder')))('rejects %j', (name) => {
    expect(parseBackupFileName(name)).toBeNull();
  });
});
