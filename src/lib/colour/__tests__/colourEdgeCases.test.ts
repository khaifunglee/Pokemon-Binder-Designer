import { classifyArtworkWindow, readArtwork } from '../classify';
import type { ArtReading } from '../classify';
import { resolveColourGroup, type ColourCardMeta } from '../resolve';

function uniform(width: number, height: number, [r, g, b]: [number, number, number], alpha = 255): Uint8Array {
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) rgba.set([r, g, b, alpha], i * 4);
  return rgba;
}

function expectFiniteReading(reading: ArtReading): void {
  expect(Number.isFinite(reading.lightness)).toBe(true);
  expect(reading.lightness).toBeGreaterThanOrEqual(0);
  expect(reading.lightness).toBeLessThanOrEqual(1);
  if (reading.hue !== null) {
    expect(Number.isFinite(reading.hue)).toBe(true);
    expect(reading.hue).toBeGreaterThanOrEqual(0);
    expect(reading.hue).toBeLessThan(360);
  }
}

describe('classification of degenerate images', () => {
  it.each([
    ['black', [0, 0, 0], 'black'],
    ['white', [255, 255, 255], 'white'],
    ['mid grey', [128, 128, 128], 'grey'],
  ] as const)('reads a uniform %s image as %s with no hue', (_label, colour, group) => {
    const reading = readArtwork(uniform(100, 140, [...colour]), 100, 140);
    expect(reading.artGroup).toBe(group);
    expect(reading.hue).toBeNull();
    expectFiniteReading(reading);
  });

  it('reads a fully transparent image by its colour channels, since alpha is ignored', () => {
    // A transparent RGBA(0,0,0,0) decode must not produce NaN or throw.
    const reading = readArtwork(uniform(60, 84, [0, 0, 0], 0), 60, 84);
    expect(reading.artGroup).toBe('black');
    expectFiniteReading(reading);
  });

  it.each([
    [1, 1],
    [1, 1000],
    [1000, 1],
    [3, 5],
    [79, 111],
    [81, 113],
  ])('reads a uniform %ix%i image without NaN', (width, height) => {
    const reading = readArtwork(uniform(width, height, [200, 30, 30]), width, height);
    expect(reading.artGroup).toBe('red');
    expectFiniteReading(reading);
  });

  it('reads a 1x1 window directly', () => {
    const reading = classifyArtworkWindow(uniform(1, 1, [20, 60, 220]), 1, 1);
    expect(reading.artGroup).toBe('blue');
    expectFiniteReading(reading);
  });

  it('keeps hue in [0, 360) for fully saturated colours every 15 degrees around the wheel', () => {
    for (let degrees = 0; degrees < 360; degrees += 15) {
      const c = 1;
      const x = 1 - Math.abs(((degrees / 60) % 2) - 1);
      const sector = Math.floor(degrees / 60);
      const [r, g, b] = [
        [c, x, 0],
        [x, c, 0],
        [0, c, x],
        [0, x, c],
        [x, 0, c],
        [c, 0, x],
      ][sector].map((v) => Math.round(v * 255));
      const reading = classifyArtworkWindow(uniform(8, 8, [r, g, b]), 8, 8);
      expectFiniteReading(reading);
      expect(reading.hue).not.toBeNull();
      // Rounding to 8-bit channels moves the hue by less than a degree.
      const gap = Math.abs(((reading.hue as number) - degrees + 540) % 360 - 180);
      expect(gap).toBeLessThan(1.5);
    }
  });

  it('accepts a buffer longer than width x height x 4 (a decoder may pad)', () => {
    const padded = new Uint8Array(8 * 8 * 4 + 64);
    padded.set(uniform(8, 8, [255, 255, 255]));
    expect(classifyArtworkWindow(padded, 8, 8).artGroup).toBe('white');
  });

  it.each([
    ['NaN width', Number.NaN, 4],
    ['infinite height', 4, Number.POSITIVE_INFINITY],
    ['negative width', -2, 4],
    ['zero height', 4, 0],
  ])('refuses %s instead of saving a bogus reading', (_label, width, height) => {
    expect(() => classifyArtworkWindow(uniform(4, 4, [1, 2, 3]), width, height)).toThrow('invalid pixel buffer');
    expect(() => readArtwork(uniform(4, 4, [1, 2, 3]), width, height)).toThrow('invalid pixel buffer');
  });

  it('refuses an empty buffer', () => {
    expect(() => readArtwork(new Uint8Array(0), 10, 10)).toThrow('invalid pixel buffer');
  });
});

describe('typeless basic Energy names', () => {
  const energy = (name: string) =>
    resolveColourGroup({ name, supertype: 'Energy', rarity: 'Common', types: [], hasImage: true } as ColourCardMeta, null, null);

  it.each([
    ['  Fire Energy  ', 'red'],
    ['\tFire Energy\n', 'red'],
    ['FIRE ENERGY', 'red'],
    ['basic GRASS energy', 'green'],
    ['Basic Colorless Energy', 'white'],
    ['Dragon Energy', 'gold'],
  ])('reads %j as %s', (name, group) => {
    expect(energy(name)).toBe(group);
  });

  it.each(['', '   ', 'Energy', 'Fire', 'Fire Energy Spark', 'Special Fire Energy', 'Rainbow Energy', 'Fire Energyx'])(
    'files the unrecognised name %j under trainer',
    (name) => {
      expect(energy(name)).toBe('trainer');
    },
  );

  it('does not read the name of a Pokémon called Fire Energy as an Energy', () => {
    const group = resolveColourGroup(
      { name: 'Fire Energy', supertype: 'Pokémon', rarity: 'Common', types: ['Water'], hasImage: true },
      null,
      null,
    );
    expect(group).toBe('blue');
  });

  it('ignores types that are not a known energy by falling back to white for a frame card', () => {
    const group = resolveColourGroup(
      { name: 'Odd', supertype: 'Pokémon', rarity: 'Common', types: ['Stellar'], hasImage: true },
      null,
      null,
    );
    expect(group).toBe('white');
  });

  it('lets a typed Energy win over its name, and an override win over both', () => {
    const meta: ColourCardMeta = { name: 'Fire Energy', supertype: 'Energy', rarity: 'Common', types: ['Water'], hasImage: true };
    expect(resolveColourGroup(meta, null, null)).toBe('blue');
    expect(resolveColourGroup(meta, null, 'pink')).toBe('pink');
  });
});
