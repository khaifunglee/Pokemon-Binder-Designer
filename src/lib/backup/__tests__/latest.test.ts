import { latestBackup } from '../latest';

const item = (fileName: string, readable: boolean) => ({
  fileName,
  summary: readable ? { binders: 1, cards: 2 } : null,
});

describe('latestBackup', () => {
  it('is null when there are no backups', () => {
    expect(latestBackup([])).toBeNull();
  });

  it('takes the newest readable backup from a newest-first list', () => {
    expect(latestBackup([item('c', false), item('b', true), item('a', true)])?.fileName).toBe('b');
  });

  it('falls back to the newest file when none can be read', () => {
    expect(latestBackup([item('b', false), item('a', false)])?.fileName).toBe('b');
  });
});
