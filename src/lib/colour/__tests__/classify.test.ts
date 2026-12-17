import { classifyArtworkWindow, readArtwork, ALGORITHM_VERSION } from '../classify';

type Rgb = [number, number, number];

function hex(value: string): Rgb {
  return [
    parseInt(value.slice(1, 3), 16),
    parseInt(value.slice(3, 5), 16),
    parseInt(value.slice(5, 7), 16),
  ];
}

/** Builds an RGBA buffer where pixel i takes its colour from colourAt(i). */
function makeImage(width: number, height: number, colourAt: (index: number) => Rgb): Uint8Array {
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const [r, g, b] = colourAt(i);
    rgba.set([r, g, b, 255], i * 4);
  }
  return rgba;
}

const solid = (colour: string, size = 20) => makeImage(size, size, () => hex(colour));

describe('classifyArtworkWindow', () => {
  it('exposes an algorithm version for cache invalidation', () => {
    expect(ALGORITHM_VERSION).toBe(1);
  });

  it('reads pure white as white', () => {
    expect(classifyArtworkWindow(solid('#ffffff'), 20, 20).artGroup).toBe('white');
  });

  it('reads near-black as black', () => {
    expect(classifyArtworkWindow(solid('#1a1a1a'), 20, 20).artGroup).toBe('black');
  });

  it('reads 60% blue and 40% white as blue', () => {
    const rgba = makeImage(20, 20, (i) => (i % 10 < 6 ? hex('#3e7bfa') : hex('#ffffff')));
    expect(classifyArtworkWindow(rgba, 20, 20).artGroup).toBe('blue');
  });

  it('files bright orange under red (there is no Orange group)', () => {
    expect(classifyArtworkWindow(solid('#ff8c1a'), 20, 20).artGroup).toBe('red');
  });

  it('files muted orange under brown', () => {
    // value 0.54, saturation 0.46: below the 0.60 value cut-off
    expect(classifyArtworkWindow(solid('#8a6a4a'), 20, 20).artGroup).toBe('brown');
  });

  it('reads a dark navy night sky as black', () => {
    expect(classifyArtworkWindow(solid('#0a1030'), 20, 20).artGroup).toBe('black');
  });

  it('returns null when four saturated hues split the window and it is not pale', () => {
    const colours = [hex('#c02020'), hex('#20a030'), hex('#2040c0'), hex('#9020b0')];
    const rgba = makeImage(20, 20, (i) => colours[i % 4]);
    const reading = classifyArtworkWindow(rgba, 20, 20);
    expect(reading.lightness).toBeLessThan(0.7);
    expect(reading.artGroup).toBeNull();
  });

  it('reports a circular mean hue, so reds either side of 0 degrees average to red', () => {
    const colours = [hex('#ff2020'), hex('#ff2080')]; // hue ~0 and ~330
    const rgba = makeImage(20, 20, (i) => colours[i % 2]);
    const hue = classifyArtworkWindow(rgba, 20, 20).hue as number;
    expect(hue === 0 || hue > 340 || hue < 20).toBe(true);
  });

  it('reports a null hue for a colourless window', () => {
    expect(classifyArtworkWindow(solid('#ffffff'), 20, 20).hue).toBeNull();
  });
});

describe('readArtwork', () => {
  it('matches cropping a pre-downscaled 80x112 image by hand', () => {
    const blue = hex('#3e7bfa');
    const white = hex('#ffffff');
    // Left half blue, right half white, at 160x224 (an exact 2x downscale)
    const big = makeImage(160, 224, (i) => (i % 160 < 80 ? blue : white));
    const small = makeImage(80, 112, (i) => (i % 80 < 40 ? blue : white));

    const left = 6; // round(80 * 0.08)
    const top = 12; // round(112 * 0.11)
    const cropWidth = 68; // round(80 * 0.92) - left
    const cropHeight = 47; // round(112 * 0.53) - top
    const cropped = new Uint8Array(cropWidth * cropHeight * 4);
    for (let y = 0; y < cropHeight; y += 1) {
      for (let x = 0; x < cropWidth; x += 1) {
        const from = ((top + y) * 80 + left + x) * 4;
        cropped.set(small.subarray(from, from + 4), (y * cropWidth + x) * 4);
      }
    }

    expect(readArtwork(big, 160, 224)).toEqual(classifyArtworkWindow(cropped, cropWidth, cropHeight));
  });
});

describe('pixel buffer guard', () => {
  it('throws on zero or negative dimensions and on a short buffer', () => {
    expect(() => readArtwork(new Uint8Array(16), 0, 4)).toThrow();
    expect(() => readArtwork(new Uint8Array(16), 4, -1)).toThrow();
    expect(() => readArtwork(new Uint8Array(15), 2, 2)).toThrow();
    expect(() => classifyArtworkWindow(new Uint8Array(15), 2, 2)).toThrow();
  });
});

describe('readArtwork on a non-integer ratio image', () => {
  it('reads a 245x337 image that is half blue and half white as blue, using every window column', () => {
    const width = 245;
    const height = 337;
    const rgba = makeImage(width, height, (i) => (i % width < 123 ? hex('#3e7bfa') : hex('#ffffff')));
    const reading = readArtwork(rgba, width, height);
    expect(reading.artGroup).toBe('blue');
    // About half the window is white (lightness 1) and half blue (about 0.6); a dropped
    // edge band or an off-by-one scale would move this noticeably.
    expect(reading.lightness).toBeGreaterThan(0.76);
    expect(reading.lightness).toBeLessThan(0.84);
  });
});
