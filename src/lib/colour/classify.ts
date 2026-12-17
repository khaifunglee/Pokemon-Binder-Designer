/**
 * Reads the artwork of a card image and says which colour group it belongs to
 * (spec 7.4). Pure: no React, Skia or DB imports. The rules and thresholds were
 * tuned against 140 real cards with the user; the fixture test is the gate, so
 * change a value only together with that test.
 */
import type { ColourGroupKey } from '../binder/groupKeys';

/** Bump when the rules change so cached readings get re-measured. */
export const ALGORITHM_VERSION = 1;

export interface ArtReading {
  /** Null when no colour dominates and the window isn't pale (resolve falls back to energy). */
  artGroup: ColourGroupKey | null;
  /** Circular mean hue in degrees of the colourful pixels; null if there are none. */
  hue: number | null;
  /** Mean HLS lightness of the whole window, 0..1. */
  lightness: number;
}

// Downscale target: fixed so results don't depend on the decoder's scaling.
const SCALED_WIDTH = 80;
const SCALED_HEIGHT = 112;
// Artwork window as fractions of the card: x 8-92%, y 11-53%.
const ART_LEFT = 0.08;
const ART_TOP = 0.11;
const ART_RIGHT = 0.92;
const ART_BOTTOM = 0.53;

const DARK_VALUE_MAX = 0.3; // HSV value below this is Black (night skies, shadows)
const ACHROMATIC_SATURATION_MAX = 0.28;
const ACHROMATIC_CHROMA_MAX = 0.18; // saturation x value
const TONE_WHITE_LIGHTNESS_MIN = 0.78; // per pixel
const TONE_BLACK_LIGHTNESS_MAX = 0.28; // per pixel
const ORANGE_BROWN_VALUE_MAX = 0.6; // orange darker than this reads as brown
const ORANGE_BROWN_SATURATION_MAX = 0.55;
const ACHROMATIC_SHARE_MIN = 0.55; // mostly colourless window
const WINDOW_WHITE_LIGHTNESS_MIN = 0.68; // colourless window tone by mean lightness
const WINDOW_GREY_LIGHTNESS_MIN = 0.42;
const DOMINANT_SHARE_MIN = 0.45; // of the colourful pixels
const LIGHT_LIGHTNESS_MIN = 0.7;
const PASTEL_VALUE_MIN = 0.5;
const PASTEL_SATURATION_MIN = 0.1;
const PASTEL_FAMILY_SHARE_MIN = 0.06;
const PASTEL_FAMILIES_MIN = 3;
const PASTEL_TOTAL_MIN = 0.5; // shiny foil sheen is only ~35%

type Tone = 'white' | 'grey' | 'black';
type PixelBin = Tone | 'red' | 'orange' | 'brown' | 'yellow' | 'green' | 'blue' | 'purple' | 'pink';
type PastelFamily = 'red' | 'yellow' | 'green' | 'blue' | 'purple' | 'pink';

interface PixelColour {
  hue: number; // degrees, 0..360
  hlsLightness: number;
  hsvSaturation: number;
  hsvValue: number;
}

function describePixel(red: number, green: number, blue: number): PixelColour {
  const r = red / 255;
  const g = green / 255;
  const b = blue / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let hue = 0;
  if (delta > 0) {
    if (max === r) hue = ((g - b) / delta) % 6;
    else if (max === g) hue = (b - r) / delta + 2;
    else hue = (r - g) / delta + 4;
    hue *= 60;
    if (hue < 0) hue += 360;
  }
  return {
    hue,
    hlsLightness: (max + min) / 2,
    hsvSaturation: max === 0 ? 0 : delta / max,
    hsvValue: max,
  };
}

function binPixel(pixel: PixelColour): PixelBin {
  const { hue, hlsLightness, hsvSaturation, hsvValue } = pixel;
  if (hsvValue < DARK_VALUE_MAX) return 'black';
  if (hsvSaturation < ACHROMATIC_SATURATION_MAX || hsvSaturation * hsvValue < ACHROMATIC_CHROMA_MAX) {
    if (hlsLightness > TONE_WHITE_LIGHTNESS_MIN) return 'white';
    return hlsLightness < TONE_BLACK_LIGHTNESS_MAX ? 'black' : 'grey';
  }
  if (hue >= 340 || hue < 15) return 'red';
  if (hue < 45) {
    // Orange is measured as its own bin so muted tones can't inflate red's
    // share; a winning orange is filed under red at the end.
    return hsvValue < ORANGE_BROWN_VALUE_MAX || hsvSaturation < ORANGE_BROWN_SATURATION_MAX ? 'brown' : 'orange';
  }
  if (hue < 70) return 'yellow';
  if (hue < 165) return 'green';
  if (hue < 255) return 'blue';
  if (hue < 290) return 'purple';
  return 'pink';
}

function pastelFamilyOf(hue: number): PastelFamily {
  if (hue >= 340 || hue < 45) return 'red';
  if (hue < 70) return 'yellow';
  if (hue < 165) return 'green';
  if (hue < 255) return 'blue';
  if (hue < 290) return 'purple';
  return 'pink';
}

/** Number of tinted hue families when the window is a pastel rainbow, else 0. */
function countPastelFamilies(pixels: PixelColour[]): number {
  const familyCounts = new Map<PastelFamily, number>();
  let tinted = 0;
  for (const pixel of pixels) {
    if (pixel.hsvValue < PASTEL_VALUE_MIN || pixel.hsvSaturation < PASTEL_SATURATION_MIN) continue;
    const family = pastelFamilyOf(pixel.hue);
    familyCounts.set(family, (familyCounts.get(family) ?? 0) + 1);
    tinted += 1;
  }
  if (tinted / pixels.length < PASTEL_TOTAL_MIN) return 0;
  let families = 0;
  for (const count of familyCounts.values()) {
    if (count / pixels.length >= PASTEL_FAMILY_SHARE_MIN) families += 1;
  }
  return families;
}

function toneByLightness(meanLightness: number): Tone {
  if (meanLightness >= WINDOW_WHITE_LIGHTNESS_MIN) return 'white';
  return meanLightness >= WINDOW_GREY_LIGHTNESS_MIN ? 'grey' : 'black';
}

/** Circular mean, so reds either side of 0 degrees don't average to green. */
function circularMeanHue(hues: number[]): number | null {
  if (hues.length === 0) return null;
  let sumSin = 0;
  let sumCos = 0;
  for (const hue of hues) {
    const radians = (hue * Math.PI) / 180;
    sumSin += Math.sin(radians);
    sumCos += Math.cos(radians);
  }
  const degrees = (Math.atan2(sumSin, sumCos) * 180) / Math.PI;
  return (degrees + 360) % 360;
}

/** A truncated or empty decode would otherwise read undefined as NaN and save a bogus reading. */
function assertPixelBuffer(rgba: Uint8Array, width: number, height: number): void {
  if (!(width > 0) || !(height > 0) || rgba.length < width * height * 4) {
    throw new Error('invalid pixel buffer');
  }
}

/** The section 7.4 rules on an already-cropped artwork window. */
export function classifyArtworkWindow(rgba: Uint8Array, width: number, height: number): ArtReading {
  assertPixelBuffer(rgba, width, height);
  const pixelCount = width * height;
  const pixels: PixelColour[] = [];
  const binCounts = new Map<PixelBin, number>(); // insertion order breaks ties like the spike
  const colourfulHues: number[] = [];
  let lightnessSum = 0;
  let achromaticCount = 0;

  for (let i = 0; i < pixelCount; i += 1) {
    const pixel = describePixel(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
    pixels.push(pixel);
    lightnessSum += pixel.hlsLightness;
    const bin = binPixel(pixel);
    binCounts.set(bin, (binCounts.get(bin) ?? 0) + 1);
    if (bin === 'white' || bin === 'grey' || bin === 'black') achromaticCount += 1;
    else colourfulHues.push(pixel.hue);
  }

  const lightness = lightnessSum / pixelCount;
  const hue = circularMeanHue(colourfulHues);

  if (achromaticCount / pixelCount >= ACHROMATIC_SHARE_MIN) {
    const tone = toneByLightness(lightness);
    const isPastelRainbow = tone === 'white' && countPastelFamilies(pixels) >= PASTEL_FAMILIES_MIN;
    return { artGroup: isPastelRainbow ? 'light' : tone, hue, lightness };
  }

  let topBin: PixelBin | null = null;
  let topCount = 0;
  for (const [bin, count] of binCounts) {
    if (bin === 'white' || bin === 'grey' || bin === 'black') continue;
    if (count > topCount) {
      topBin = bin;
      topCount = count;
    }
  }
  const colourfulCount = pixelCount - achromaticCount;
  if (topBin !== null && topCount / colourfulCount >= DOMINANT_SHARE_MIN) {
    return { artGroup: topBin === 'orange' ? 'red' : (topBin as ColourGroupKey), hue, lightness };
  }
  return { artGroup: lightness >= LIGHT_LIGHTNESS_MIN ? 'light' : null, hue, lightness };
}

/** Area-averages the source pixels that fall in each target cell (a box filter). */
function boxDownscaleRegion(
  rgba: Uint8Array,
  width: number,
  height: number,
  region: { left: number; top: number; right: number; bottom: number },
): { rgba: Uint8Array; width: number; height: number } {
  const outWidth = region.right - region.left;
  const outHeight = region.bottom - region.top;
  const out = new Uint8Array(outWidth * outHeight * 4);
  for (let cellY = 0; cellY < outHeight; cellY += 1) {
    const targetY = region.top + cellY;
    const sourceTop = Math.min(height - 1, Math.floor((targetY * height) / SCALED_HEIGHT));
    const sourceBottom = Math.max(sourceTop + 1, Math.min(height, Math.ceil(((targetY + 1) * height) / SCALED_HEIGHT)));
    for (let cellX = 0; cellX < outWidth; cellX += 1) {
      const targetX = region.left + cellX;
      const sourceLeft = Math.min(width - 1, Math.floor((targetX * width) / SCALED_WIDTH));
      const sourceRight = Math.max(sourceLeft + 1, Math.min(width, Math.ceil(((targetX + 1) * width) / SCALED_WIDTH)));
      let red = 0;
      let green = 0;
      let blue = 0;
      let samples = 0;
      for (let y = sourceTop; y < sourceBottom; y += 1) {
        for (let x = sourceLeft; x < sourceRight; x += 1) {
          const at = (y * width + x) * 4;
          red += rgba[at];
          green += rgba[at + 1];
          blue += rgba[at + 2];
          samples += 1;
        }
      }
      // Alpha is ignored: card images are opaque.
      const to = (cellY * outWidth + cellX) * 4;
      out[to] = Math.round(red / samples);
      out[to + 1] = Math.round(green / samples);
      out[to + 2] = Math.round(blue / samples);
      out[to + 3] = 255;
    }
  }
  return { rgba: out, width: outWidth, height: outHeight };
}

/** Box-downscales to 80x112, crops the artwork window, then classifies it. */
export function readArtwork(rgba: Uint8Array, width: number, height: number): ArtReading {
  assertPixelBuffer(rgba, width, height);
  const window = boxDownscaleRegion(rgba, width, height, {
    left: Math.round(SCALED_WIDTH * ART_LEFT),
    top: Math.round(SCALED_HEIGHT * ART_TOP),
    right: Math.round(SCALED_WIDTH * ART_RIGHT),
    bottom: Math.round(SCALED_HEIGHT * ART_BOTTOM),
  });
  return classifyArtworkWindow(window.rgba, window.width, window.height);
}
