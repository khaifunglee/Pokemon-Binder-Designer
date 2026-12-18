import * as FileSystem from 'expo-file-system/legacy';

import { errorSummary } from '../lib/errorSummary';

/** Whether a URI points inside the app cache, with no ".." segment to climb out. */
function isInsideCacheDirectory(uri: string): boolean {
  const cacheDirectory = FileSystem.cacheDirectory;
  if (!cacheDirectory || !uri.startsWith(cacheDirectory)) return false;
  let decoded: string;
  try {
    decoded = decodeURIComponent(uri);
  } catch {
    return false;
  }
  return !decoded.split('/').includes('..');
}

/**
 * Delete the document picker's cached copy of a picked file (an imported CSV or a restored
 * backup), so the user's data doesn't stay on disk after it was read. Only cache copies are
 * deleted, never the user's own file; a failed delete is logged and otherwise ignored.
 */
export async function deletePickedFileCopy(uri: string): Promise<void> {
  if (!isInsideCacheDirectory(uri)) return;
  try {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch (e) {
    console.warn('Could not delete the picked file copy', errorSummary(e));
  }
}
