import { backupLabel, formatBackupDate } from '../label';

// Local-time constructor, so the expected text holds in any time zone.
const createdAt = new Date(2026, 10, 25, 14, 3);

describe('formatBackupDate', () => {
  it('shows the day and a 24-hour time', () => {
    expect(formatBackupDate(createdAt)).toBe('25 Nov 2026, 14:03');
  });
});

describe('backupLabel', () => {
  it.each([
    ['manual', 'Manual'],
    ['pre-restore', 'Before restore'],
    ['pre-update', 'Before app update'],
  ] as const)('names when and why a %s backup was made', (reason, text) => {
    expect(backupLabel({ createdAt, reason })).toBe(`25 Nov 2026, 14:03 · ${text}`);
  });
});
