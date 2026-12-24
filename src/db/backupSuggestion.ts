import { errorSummary } from '../lib/errorSummary';
import { BACKUP_SUGGESTED_KEY } from '../lib/settings';
import { getSetting, setSetting } from './appSettings';
import type { Db } from './client';

/**
 * Whether to suggest saving a backup, which happens once. It runs after an import has already
 * succeeded, so it never throws: a flag that can't be read means no suggestion, and one that
 * can't be saved means the next import suggests again.
 */
export async function takeBackupSuggestion(db: Db): Promise<boolean> {
  try {
    if ((await getSetting(db, BACKUP_SUGGESTED_KEY)) !== null) return false;
  } catch (e) {
    console.warn('[backup] suggestion flag read failed', errorSummary(e));
    return false;
  }
  try {
    await setSetting(db, BACKUP_SUGGESTED_KEY, 'true');
  } catch (e) {
    console.warn('[backup] suggestion flag write failed', errorSummary(e));
  }
  return true;
}
