import * as FileSystem from 'expo-file-system/legacy';

import { errorSummary } from '../lib/errorSummary';

/**
 * Whether a URI points strictly inside the app cache: never the cache directory itself
 * (deleting that would wipe every cached image), and no "." or ".." segment to step out.
 */
function isInsideCacheDirectory(uri: string): boolean {
  const cacheDirectory = FileSystem.cacheDirectory;
  if (!cacheDirectory || !uri.startsWith(cacheDirectory)) return false;
  let decodedRest: string;
  try {
    decodedRest = decodeURIComponent(uri.slice(cacheDirectory.length));
  } catch {
    return false;
  }
  const segments = decodedRest.split('/').filter((segment) => segment !== '');
  return segments.length > 0 && !segments.some((segment) => segment === '.' || segment === '..');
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
