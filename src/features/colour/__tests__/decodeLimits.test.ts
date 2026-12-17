import { assertDecodableSize, MAX_DECODED_PIXELS } from '../decodeLimits';

describe('assertDecodableSize', () => {
  it('accepts an image at the pixel cap', () => {
    expect(() => assertDecodableSize(1000, MAX_DECODED_PIXELS / 1000)).not.toThrow();
  });

  it('rejects an image over the pixel cap', () => {
    expect(() => assertDecodableSize(1001, 1000)).toThrow(/too large/);
  });

  it('rejects empty or non-finite dimensions', () => {
    expect(() => assertDecodableSize(0, 10)).toThrow();
    expect(() => assertDecodableSize(NaN, 10)).toThrow();
  });
});
