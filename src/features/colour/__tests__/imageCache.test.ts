import * as FileSystem from 'expo-file-system/legacy';
import { Image } from 'expo-image';

import { MAX_IMAGE_BYTES } from '../fetchImageBytes';
import { readCachedImageBytes } from '../imageCache';

jest.mock('expo-image', () => ({ Image: { getCachePathAsync: jest.fn() } }));
jest.mock('expo-file-system/legacy', () => ({
  getInfoAsync: jest.fn(),
  readAsStringAsync: jest.fn(),
}));

const getCachePathAsync = Image.getCachePathAsync as jest.Mock;
const getInfoAsync = FileSystem.getInfoAsync as jest.Mock;
const readAsStringAsync = FileSystem.readAsStringAsync as jest.Mock;
const URL = 'https://assets.tcgdex.net/en/sv/sv1/1/low.webp';

describe('readCachedImageBytes', () => {
  it('reads the cached file as bytes, adding the file:// scheme to a bare path', async () => {
    getCachePathAsync.mockResolvedValue('/cache/abc');
    getInfoAsync.mockResolvedValue({ exists: true, isDirectory: false, size: 3 });
    readAsStringAsync.mockResolvedValue('AQID'); // bytes 1, 2, 3
    const bytes = await readCachedImageBytes(URL);
    expect(Array.from(bytes ?? [])).toEqual([1, 2, 3]);
    expect(getCachePathAsync).toHaveBeenCalledWith(URL);
    expect(readAsStringAsync).toHaveBeenCalledWith('file:///cache/abc', { encoding: 'base64' });
  });

  it('returns null when the image is not cached', async () => {
    getCachePathAsync.mockResolvedValue(null);
    await expect(readCachedImageBytes(URL)).resolves.toBeNull();
    expect(readAsStringAsync).not.toHaveBeenCalled();
  });

  it('refuses a cached file over 512 KB without reading it', async () => {
    getCachePathAsync.mockResolvedValue('file:///cache/big');
    getInfoAsync.mockResolvedValue({ exists: true, isDirectory: false, size: MAX_IMAGE_BYTES + 1 });
    await expect(readCachedImageBytes(URL)).resolves.toBeNull();
    expect(readAsStringAsync).not.toHaveBeenCalled();
  });

  it('returns null rather than throwing when the cache lookup fails', async () => {
    getCachePathAsync.mockRejectedValue(new Error('no native module'));
    await expect(readCachedImageBytes(URL)).resolves.toBeNull();
  });
});
