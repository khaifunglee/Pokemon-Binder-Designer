import { AlphaType, ColorType, Skia } from '@shopify/react-native-skia';

import { isAllowedImageUrl } from '../../lib/tcgdex/imageUrl';
import { assertDecodableSize } from './decodeLimits';
import { fetchImageBytes } from './fetchImageBytes';
import type { FetchedImage } from './fetchImageBytes';
import { readCachedImageBytes } from './imageCache';

export type DecodeResult = { pixels: Uint8Array; width: number; height: number } | 'no-image';

/**
 * Reads a card image (from expo-image's disk cache when it has it, else downloaded) and
 * returns its RGBA pixels. A 404 means the catalogue has no
 * image for this card ('no-image'); anything else that goes wrong throws, so the queue
 * leaves the card pending and retries later. Runs on the JS thread: Skia decoding
 * is fast enough for a 245px image, and the queue yields between cards.
 */
export async function decodeImagePixels(uri: string): Promise<DecodeResult> {
  // A URL off the allowlist is treated as a card with no image: no request is made.
  if (!isAllowedImageUrl(uri)) return 'no-image';
  let fetched = await fetchImageBytes(uri, { readCached: readCachedImageBytes });
  let image = fetched.ok ? decodeBytes(fetched) : null;
  // The cache may hold a format Skia can't read (it belongs to expo-image); download instead.
  if (!image && fetched.fromCache) {
    fetched = await fetchImageBytes(uri);
    image = fetched.ok ? decodeBytes(fetched) : null;
  }
  if (fetched.status === 404) return 'no-image';
  if (!fetched.ok) throw new Error(`image request failed (${fetched.status})`);
  if (!image) throw new Error('image could not be decoded');

  const width = image.width();
  const height = image.height();
  assertDecodableSize(width, height);
  // Unpremultiplied so semi-transparent edge pixels keep their true colour.
  const pixels = image.readPixels(0, 0, {
    width,
    height,
    colorType: ColorType.RGBA_8888,
    alphaType: AlphaType.Unpremul,
  });
  // RGBA_8888 comes back as bytes; Float32Array is only for float colour types.
  if (!(pixels instanceof Uint8Array)) throw new Error('image pixels could not be read');
  return { pixels, width, height };
}

function decodeBytes(fetched: FetchedImage) {
  return Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(fetched.bytes));
}
