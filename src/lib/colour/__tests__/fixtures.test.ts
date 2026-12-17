import fixtures from '../__fixtures__/artwork-windows.json';
import { classifyArtworkWindow } from '../classify';
import { resolveColourGroup } from '../resolve';

interface Fixture {
  id: string;
  supertype: string;
  rarity: string;
  types: string[];
  expected: string[];
  knownMiss?: string;
  width: number;
  height: number;
  rgb: string;
}

function rgbToRgba(base64: string): Uint8Array {
  const rgb = Buffer.from(base64, 'base64');
  const rgba = new Uint8Array((rgb.length / 3) * 4);
  for (let i = 0; i < rgb.length / 3; i += 1) {
    rgba.set([rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2], 255], i * 4);
  }
  return rgba;
}

describe("the user's colour verdicts (spec 15)", () => {
  for (const fixture of fixtures as Fixture[]) {
    if (fixture.knownMiss) {
      it.todo(`${fixture.id}: ${fixture.knownMiss}`);
      continue;
    }
    it(`${fixture.id} lands in ${fixture.expected.join(' or ')}`, () => {
      const reading = classifyArtworkWindow(rgbToRgba(fixture.rgb), fixture.width, fixture.height);
      const group = resolveColourGroup(
        { name: fixture.id, supertype: fixture.supertype, rarity: fixture.rarity, types: fixture.types, hasImage: true },
        { status: 'measured', ...reading },
        null,
      );
      expect(fixture.expected).toContain(group);
    });
  }
});
