import * as FileSystem from 'expo-file-system/legacy';
import { Image } from 'expo-image';

import { MAX_IMAGE_BYTES } from './fetchImageBytes';

/**
 * Reads a card image from expo-image's disk cache, so a card the user has already seen
 * costs no download. Returns null when it isn't cached, is over the size cap, or anything
 * fails: the caller then downloads as usual.
 */
export async function readCachedImageBytes(uri: string): Promise<Uint8Array | null> {
  try {
    const path = await Image.getCachePathAsync(uri);
    if (!path) return null;
    // The native cache returns a bare path; the file system API wants a file:// URI.
    const fileUri = path.startsWith('file://') ? path : `file://${path}`;
    const info = await FileSystem.getInfoAsync(fileUri);
    // Checked before reading so an oversized file is never loaded into memory (D43).
    if (!info.exists || info.isDirectory || info.size > MAX_IMAGE_BYTES) return null;
    const base64 = await FileSystem.readAsStringAsync(fileUri, { encoding: 'base64' });
    const bytes = base64ToBytes(base64);
    return bytes.byteLength > 0 && bytes.byteLength <= MAX_IMAGE_BYTES ? bytes : null;
  } catch {
    return null;
  }
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
