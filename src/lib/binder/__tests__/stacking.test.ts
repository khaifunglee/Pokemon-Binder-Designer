import { planStackOff, planStackOn, resolveDrop, resolvePlacement, stackPocketByCard } from '../stacking';

describe('resolvePlacement', () => {
  const pocket = (slotId: string, cardId: string | null, variant: string | null) => ({
    slotId,
    cardId,
    variant,
  });
  const base = {
    stacking: true,
    placeMarksOwned: true,
    targetSlotId: 't',
    cardId: 'c1',
    variant: 'holofoil',
    binderPockets: [] as ReturnType<typeof pocket>[],
    printPlacedElsewhere: false,
  };

  it('stacks onto the first pocket holding another variant when this print is not in the binder', () => {
    expect(
      resolvePlacement({
        ...base,
        binderPockets: [
          pocket('a', 'c2', 'normal'),
          pocket('b', 'c1', 'normal'),
          pocket('c', 'c1', 'reverseHolofoil'),
          pocket('t', null, null),
        ],
      }),
    ).toEqual({ action: 'stack', slotId: 'b' });
  });

  it('places a second copy when the same print is already in the binder, with spares when the setting is on', () => {
    expect(
      resolvePlacement({
        ...base,
        binderPockets: [pocket('a', 'c1', 'normal'), pocket('b', 'c1', 'holofoil'), pocket('t', null, null)],
        printPlacedElsewhere: true,
      }),
    ).toEqual({ action: 'place', slotId: 't', markOwned: true, markSpares: true });
  });

  it('always places when stacking is off', () => {
    expect(
      resolvePlacement({
        ...base,
        stacking: false,
        binderPockets: [pocket('a', 'c1', 'normal'), pocket('t', null, null)],
      }),
    ).toEqual({ action: 'place', slotId: 't', markOwned: true, markSpares: false });
  });

  it('marks nothing owned when placing does not mark owned', () => {
    expect(
      resolvePlacement({
        ...base,
        placeMarksOwned: false,
        printPlacedElsewhere: true,
        binderPockets: [pocket('a', 'c1', 'holofoil'), pocket('t', null, null)],
      }),
    ).toEqual({ action: 'place', slotId: 't', markOwned: false, markSpares: false });
  });

  it('sets no spares when the print is not placed anywhere else', () => {
    expect(
      resolvePlacement({ ...base, binderPockets: [pocket('t', null, null)], printPlacedElsewhere: false }),
    ).toEqual({ action: 'place', slotId: 't', markOwned: true, markSpares: false });
  });

  it('sets no spares when only the target pocket already holds the same print', () => {
    expect(
      resolvePlacement({
        ...base,
        binderPockets: [pocket('t', 'c1', 'holofoil')],
        printPlacedElsewhere: false,
      }),
    ).toEqual({ action: 'place', slotId: 't', markOwned: true, markSpares: false });
  });

  it('never stacks onto a pocket whose variant is unknown', () => {
    expect(
      resolvePlacement({ ...base, binderPockets: [pocket('a', 'c1', null), pocket('t', null, null)] }),
    ).toEqual({ action: 'place', slotId: 't', markOwned: true, markSpares: false });
  });
});

describe('resolveDrop', () => {
  const at = (cardId: string | null, variant: string | null) => ({ cardId, variant });

  it('merges the same card with different variants when stacking is on', () => {
    expect(resolveDrop({ stacking: true, source: at('c1', 'holofoil'), target: at('c1', 'normal') })).toBe(
      'merge',
    );
  });

  it('swaps the same card and same variant', () => {
    expect(resolveDrop({ stacking: true, source: at('c1', 'normal'), target: at('c1', 'normal') })).toBe(
      'swap',
    );
  });

  it('swaps when stacking is off', () => {
    expect(resolveDrop({ stacking: false, source: at('c1', 'holofoil'), target: at('c1', 'normal') })).toBe(
      'swap',
    );
  });

  it('swaps different cards, empty targets and unknown variants', () => {
    expect(resolveDrop({ stacking: true, source: at('c1', 'holofoil'), target: at('c2', 'normal') })).toBe(
      'swap',
    );
    expect(resolveDrop({ stacking: true, source: at('c1', 'holofoil'), target: at(null, null) })).toBe('swap');
    expect(resolveDrop({ stacking: true, source: at('c1', null), target: at('c1', 'normal') })).toBe('swap');
    expect(resolveDrop({ stacking: true, source: at('c1', 'holofoil'), target: at('c1', null) })).toBe('swap');
  });
});

describe('planStackOn', () => {
  const s = (slotId: string, cardId: string | null, variant: string | null) => ({
    slotId,
    cardId,
    variant,
  });

  it('merges other variants of a card into its first pocket', () => {
    expect(
      planStackOn([
        s('a', 'c1', 'normal'),
        s('b', 'c1', 'reverseHolofoil'),
        s('c', 'c1', 'normal'),
        s('d', 'c2', 'holofoil'),
      ]),
    ).toEqual({ clears: ['b'], ownVariants: [{ cardId: 'c1', variant: 'reverseHolofoil' }] });
  });

  it('never merges a pocket with a null variant and never keys on one', () => {
    expect(planStackOn([s('a', 'c1', null), s('b', 'c1', 'normal'), s('c', 'c1', 'holofoil')])).toEqual({
      clears: ['c'],
      ownVariants: [{ cardId: 'c1', variant: 'holofoil' }],
    });
  });
});

describe('planStackOff', () => {
  const s = (slotId: string, cardId: string | null, variant: string | null) => ({
    slotId,
    cardId,
    variant,
  });

  it('fills exactly the missing variants: 3 cards x 3 owned gives 6 fills, in card order', () => {
    const owned = new Map([
      ['c1', ['normal', 'holofoil', 'reverseHolofoil']],
      ['c2', ['normal', 'holofoil', 'reverseHolofoil']],
      ['c3', ['normal', 'holofoil', 'reverseHolofoil']],
    ]);
    expect(planStackOff([s('a', 'c1', 'normal'), s('b', 'c2', 'normal'), s('c', 'c3', 'normal')], owned)).toEqual({
      fills: [
        { cardId: 'c1', variant: 'holofoil', slotId: null },
        { cardId: 'c1', variant: 'reverseHolofoil', slotId: null },
        { cardId: 'c2', variant: 'holofoil', slotId: null },
        { cardId: 'c2', variant: 'reverseHolofoil', slotId: null },
        { cardId: 'c3', variant: 'holofoil', slotId: null },
        { cardId: 'c3', variant: 'reverseHolofoil', slotId: null },
      ],
    });
  });

  it('gives no fill for a variant already in its own pocket', () => {
    const owned = new Map([['c1', ['normal', 'holofoil']]]);
    expect(planStackOff([s('a', 'c1', 'normal'), s('b', 'c1', 'holofoil')], owned)).toEqual({ fills: [] });
  });

  it('counts a null-variant pocket as the card being present but holding no variant', () => {
    const owned = new Map([['c1', ['normal']]]);
    expect(planStackOff([s('a', 'c1', null)], owned)).toEqual({
      fills: [{ cardId: 'c1', variant: 'normal', slotId: null }],
    });
  });

  it('ignores owned variants of cards that are not in the binder', () => {
    const owned = new Map([['other', ['normal']]]);
    expect(planStackOff([s('a', 'c1', 'normal'), s('b', null, null)], owned)).toEqual({ fills: [] });
  });
});

describe('stackPocketByCard', () => {
  const s = (slotId: string, cardId: string | null, variant: string | null) => ({
    slotId,
    cardId,
    variant,
  });

  it("picks each card's first pocket, so only one copy carries the stack", () => {
    const stacks = stackPocketByCard([
      s('e', null, null),
      s('a', 'c1', 'normal'),
      s('b', 'c1', 'normal'),
      s('c', 'c2', 'holofoil'),
      s('d', 'c1', 'normal'),
    ]);
    expect(stacks).toEqual(new Map([['c1', 'a'], ['c2', 'c']]));
  });

  it('matches planStackOn: a pocket with a variant beats an earlier null-variant pocket', () => {
    expect(stackPocketByCard([s('n', 'c1', null), s('a', 'c1', 'normal')])).toEqual(
      new Map([['c1', 'a']]),
    );
  });

  it('falls back to the first pocket when none of the card has a variant', () => {
    expect(stackPocketByCard([s('n1', 'c1', null), s('n2', 'c1', null)])).toEqual(
      new Map([['c1', 'n1']]),
    );
  });
});
