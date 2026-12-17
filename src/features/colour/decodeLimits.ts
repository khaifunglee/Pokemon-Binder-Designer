/** Largest decoded image the colour queue will read pixels from (card art is ~245x342). */
export const MAX_DECODED_PIXELS = 1_000_000;

/** Throws before readPixels allocates a buffer for an oversized or degenerate image. */
export function assertDecodableSize(width: number, height: number): void {
  if (!(width > 0) || !(height > 0) || !Number.isFinite(width) || !Number.isFinite(height)) {
    throw new Error('image has no size');
  }
  if (width * height > MAX_DECODED_PIXELS) throw new Error('image too large to decode');
}
