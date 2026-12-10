import type { StackSlot } from '../../binder/stacking';
import { parseImportCsv } from '../formats';
import { planImport } from '../resolve';

/**
 * Step 4a import rules: quantity > 1 sets spares, 1 just owns, < 1 is skipped,
 * no upper cap; prints already in the binder are never placed again.
 */

function parseQuantity(cell: string) {
  return parseImportCsv(`Name,Set,Number,Quantity\nPikachu,sv1,25,${cell}\n`);
}

describe('parseImportCsv quantity cells', () => {
  it.each(['0', '0.0', '-0'])('skips quantity %s as zero-quantity', (cell) => {
    const parsed = parseQuantity(cell);
    expect(parsed.rows).toEqual([]);
    expect(parsed.skipped).toEqual([
      { line: 2, kind: 'zero-quantity', reason: '0 copies' },
    ]);
  });

  it.each([
    ['0.5', 'bad quantity "0.5"'],
    ['-1', 'bad quantity "-1"'],
    ['NaN', 'bad quantity "NaN"'],
    ['abc', 'bad quantity "abc"'],
    ['2 copies', 'bad quantity "2 copies"'],
    ['Infinity', 'bad quantity "Infinity"'],
    ['1e400', 'bad quantity "1e400"'],
  ])('skips quantity %s with a reason', (cell, reason) => {
    const parsed = parseQuantity(cell);
    expect(parsed.rows).toEqual([]);
    expect(parsed.skipped).toEqual([{ line: 2, kind: 'bad-quantity', reason }]);
  });

  it.each([
    ['1', 1],
    ['2', 2],
    [' 3 ', 3],
    ['1.9', 1],
    ['2.5', 2],
    ['999999', 999999],
    ['1e6', 1_000_000],
  ])('reads quantity %s as %d', (cell, expected) => {
    const parsed = parseQuantity(cell);
    expect(parsed.skipped).toEqual([]);
    expect(parsed.rows[0].quantity).toBe(expected);
  });

  it('treats an empty quantity cell as one copy', () => {
    expect(parseQuantity('').rows[0].quantity).toBe(1);
  });

  it('treats a missing quantity column as one copy', () => {
    const parsed = parseImportCsv('Name,Set,Number\nPikachu,sv1,25\n');
    expect(parsed.rows[0].quantity).toBe(1);
  });

  it('skips a quoted thousands-separated quantity rather than misreading it', () => {
    const parsed = parseImportCsv('Name,Set,Number,Quantity\nPikachu,sv1,25,"1,000"\n');
    expect(parsed.rows).toEqual([]);
    expect(parsed.skipped).toHaveLength(1);
  });
});

describe('parse -> plan: quantity decides spares only', () => {
  const plan = (quantity: number) => planImport([{ cardId: 'a', variant: 'normal', quantity }], false, []);

  it('quantity 1.9 floors to 1: owned without spares', () => {
    const q = parseQuantity('1.9').rows[0].quantity;
    expect(plan(q).owned).toEqual([{ cardId: 'a', variant: 'normal', spares: false }]);
  });

  it('a huge quantity is one pocket with spares, no cap', () => {
    const q = parseQuantity('99999999999').rows[0].quantity;
    const result = plan(q);
    expect(result.placements).toHaveLength(1);
    expect(result.owned).toEqual([{ cardId: 'a', variant: 'normal', spares: true }]);
  });
});

describe('planImport edge cases', () => {
  const p = (slotId: string, cardId: string | null, variant: string | null): StackSlot => ({
    slotId,
    cardId,
    variant,
  });

  it('returns an empty plan for an empty file', () => {
    expect(planImport([], true, [])).toEqual({ placements: [], owned: [], sparesCount: 0 });
  });

  it('marks spares when two quantity-1 rows list the same print', () => {
    const result = planImport(
      [
        { cardId: 'a', variant: 'normal', quantity: 1 },
        { cardId: 'a', variant: 'normal', quantity: 1 },
      ],
      false,
      [],
    );
    expect(result.owned).toEqual([{ cardId: 'a', variant: 'normal', spares: true }]);
    expect(result.placements).toEqual([{ cardId: 'a', variant: 'normal' }]);
    expect(result.sparesCount).toBe(1);
  });

  it('with stacking, places the first row variant for a card and owns every variant', () => {
    const result = planImport(
      [
        { cardId: 'a', variant: 'reverseHolofoil', quantity: 1 },
        { cardId: 'a', variant: 'normal', quantity: 3 },
      ],
      true,
      [],
    );
    expect(result.placements).toEqual([{ cardId: 'a', variant: 'reverseHolofoil' }]);
    expect(result.owned).toEqual([
      { cardId: 'a', variant: 'reverseHolofoil', spares: false },
      { cardId: 'a', variant: 'normal', spares: true },
    ]);
  });

  it('without stacking, places a print next to an existing null-variant pocket of the card', () => {
    const result = planImport([{ cardId: 'a', variant: 'normal', quantity: 1 }], false, [p('s1', 'a', null)]);
    expect(result.placements).toEqual([{ cardId: 'a', variant: 'normal' }]);
  });

  it('with stacking, a null-variant pocket of the card counts as the card being placed', () => {
    const result = planImport([{ cardId: 'a', variant: 'normal', quantity: 1 }], true, [p('s1', 'a', null)]);
    expect(result.placements).toEqual([]);
    expect(result.owned).toEqual([{ cardId: 'a', variant: 'normal', spares: false }]);
  });

  it('still marks a print already in the binder owned, with spares when the file has several', () => {
    const result = planImport([{ cardId: 'a', variant: 'normal', quantity: 4 }], false, [p('s1', 'a', 'normal')]);
    expect(result.placements).toEqual([]);
    expect(result.owned).toEqual([{ cardId: 'a', variant: 'normal', spares: true }]);
  });

  it('places a print already held in the binder under a different variant (stacking off)', () => {
    const result = planImport([{ cardId: 'a', variant: 'holofoil', quantity: 1 }], false, [p('s1', 'a', 'normal')]);
    expect(result.placements).toEqual([{ cardId: 'a', variant: 'holofoil' }]);
  });

  it('re-importing its own output adds no pockets (idempotent), stacking on and off', () => {
    const rows = [
      { cardId: 'a', variant: 'normal', quantity: 1 },
      { cardId: 'a', variant: 'holofoil', quantity: 2 },
      { cardId: 'b', variant: 'reverseHolofoil', quantity: 1 },
    ];
    for (const stacking of [false, true]) {
      const first = planImport(rows, stacking, []);
      const pockets = first.placements.map((pl, i) => p(`s${i}`, pl.cardId, pl.variant));
      expect(planImport(rows, stacking, pockets).placements).toEqual([]);
    }
  });

  it('counts spares per print, so one card with two duplicated variants counts twice', () => {
    const result = planImport(
      [
        { cardId: 'a', variant: 'normal', quantity: 2 },
        { cardId: 'a', variant: 'holofoil', quantity: 2 },
      ],
      false,
      [],
    );
    expect(result.sparesCount).toBe(2);
  });

  it('a stacking import into a binder holding a print gives that card no new pocket for another variant', () => {
    const result = planImport(
      [{ cardId: 'a', variant: 'reverseHolofoil', quantity: 1 }],
      true,
      [p('s1', 'a', 'normal')],
    );
    expect(result.placements).toEqual([]);
    expect(result.owned).toEqual([{ cardId: 'a', variant: 'reverseHolofoil', spares: false }]);
  });
});
