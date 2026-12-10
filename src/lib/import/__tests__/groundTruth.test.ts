import { readFileSync } from 'fs';
import { join } from 'path';

import { parseImportCsv } from '../formats';
import { planImport, resolveRows } from '../resolve';
import type { CardRef, SetRef } from '../resolve';

// The user's real exports, resolved against a snapshot of the real catalogue.
const fixture = (name: string) => readFileSync(join(__dirname, '../__fixtures__', name), 'utf8');
const snapshot = JSON.parse(fixture('catalogue-snapshot.json')) as {
  sets: SetRef[];
  cards: Record<string, CardRef[]>;
};

const sparesKeys = (plan: ReturnType<typeof planImport>) =>
  plan.owned
    .filter((o) => o.spares)
    .map((o) => `${o.cardId}:${o.variant}`)
    .sort();

function run(csvName: string) {
  const parsed = parseImportCsv(fixture(csvName));
  const resolution = resolveRows(parsed.rows, snapshot.sets, (id) =>
    Object.hasOwn(snapshot.cards, id) ? snapshot.cards[id] : [],
  );
  const keys = resolution.matched.map((m) => `${m.cardId}:${m.variant}`).sort();
  const plan = (stacking: boolean) =>
    planImport(
      resolution.matched.map((m) => ({ cardId: m.cardId, variant: m.variant, quantity: m.row.quantity })),
      stacking,
      [],
    );
  return { parsed, resolution, keys, plan };
}

describe('ground truth: pkmnbindr export', () => {
  const { parsed, resolution, keys, plan } = run('pkmnbindr.csv');

  it('resolves every row to the expected print', () => {
    const expected = [
      'me06-017:normal',
      'me06-017:normal',
      'me06-017:reverseHolofoil',
      'sv04.5-104:holofoil',
      'sv01-023:holofoil',
      'base1-1:holofoil',
      'base1-1:holofoil',
      'base1-1:holofoil',
      'base1-1:holofoil',
      'me06-108:holofoil',
      'swsh10tg-TG03:holofoil',
      '30th-c-008:holofoil',
      'mep-001:holofoil',
      'sv06-132:normal',
      'sv09-155:normal',
      'me06-055:normal',
      'sv03.5-032:normal',
      'sv10.5b-046:holofoil',
      '30th-c-026:holofoil',
      'mee-001:normal',
    ].sort();
    expect(keys).toEqual(expected);
  });

  it('reports only the McDonald\'s 2026 row, on line 15, and skips one Japanese row', () => {
    expect(resolution.problems).toHaveLength(1);
    expect(resolution.problems[0].line).toBe(15);
    expect(resolution.problems[0].detail).toMatch(/^set not recognized/);
    expect(parsed.skipped.filter((s) => s.kind === 'japanese')).toHaveLength(1);
    expect(parsed.skipped).toHaveLength(1);
  });

  it('has no variant warnings', () => {
    expect(resolution.matched.filter((m) => m.variantWarning !== null)).toEqual([]);
  });

  it('plans 16 pockets with 2 spares, or 15 when stacking', () => {
    const off = plan(false);
    expect(off.placements).toHaveLength(16);
    expect(off.sparesCount).toBe(2);
    expect(sparesKeys(off)).toEqual(['base1-1:holofoil', 'me06-017:normal']);
    expect(plan(true).placements).toHaveLength(15);
  });
});

describe('ground truth: TCGplayer app export', () => {
  const { parsed, resolution, keys, plan } = run('tcgplayer.csv');

  it('resolves every row to the expected print', () => {
    const expected = [
      'swsh8-114:holofoil',
      'sv10.5b-046:holofoil',
      'ecard2-96:normal',
      'pl2-71:normal',
      'swsh4.5-60:normal',
      'swsh9-115:normal',
      'mep-001:holofoil',
      '30th-c-008:holofoil',
      'swsh10tg-TG03:holofoil',
      'me06-108:holofoil',
      'base1-1:holofoil',
      'lc-1:holofoil',
      'base4-1:holofoil',
      'sv01-023:holofoil',
      'sv04.5-104:holofoil',
      'me06-017:normal',
    ].sort();
    expect(keys).toEqual(expected);
  });

  it('has no problems, three skips and no variant warnings', () => {
    expect(resolution.problems).toEqual([]);
    expect(parsed.skipped.map((s) => `${s.line}:${s.kind}`)).toEqual([
      '2:sealed',
      '3:japanese',
      '10:japanese',
    ]);
    expect(resolution.matched.filter((m) => m.variantWarning !== null)).toEqual([]);
  });

  it('plans 16 pockets with 1 spare', () => {
    const off = plan(false);
    expect(off.placements).toHaveLength(16);
    expect(off.sparesCount).toBe(1);
    expect(sparesKeys(off)).toEqual(['me06-017:normal']);
  });
});
