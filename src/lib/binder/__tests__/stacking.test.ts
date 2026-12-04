import { planStackOff, planStackOn, resolvePlacement } from '../stacking';

const existing = [
  { slotId: 's1', cardId: 'cel25-1', quantity: 1 },
  { slotId: 's2', cardId: 'cel25-2', quantity: 3 },
];

describe('resolvePlacement', () => {
  it('places normally when stacking is off', () => {
    expect(
      resolvePlacement({ variantStacking: false, cardId: 'cel25-1', existing }),
    ).toEqual({ action: 'place' });
  });

  it('places normally when the card is not in the binder', () => {
    expect(
      resolvePlacement({ variantStacking: true, cardId: 'cel25-99', existing }),
    ).toEqual({ action: 'place' });
  });

  it('stacks onto the existing pocket and bumps quantity', () => {
    expect(
      resolvePlacement({ variantStacking: true, cardId: 'cel25-2', existing }),
    ).toEqual({ action: 'stack', slotId: 's2', newQuantity: 4 });
  });

  it('handles an empty binder', () => {
    expect(
      resolvePlacement({ variantStacking: true, cardId: 'cel25-1', existing: [] }),
    ).toEqual({ action: 'place' });
  });
});

describe('stacking never exceeds MAX_COPIES (999)', () => {
  it('stacks onto a pocket holding 998, reaching 999', () => {
    expect(
      resolvePlacement({
        variantStacking: true,
        cardId: 'a',
        existing: [{ slotId: 's1', cardId: 'a', quantity: 998 }],
      }),
    ).toEqual({ action: 'stack', slotId: 's1', newQuantity: 999 });
  });

  it('places a new pocket when the only stack is full', () => {
    expect(
      resolvePlacement({
        variantStacking: true,
        cardId: 'a',
        existing: [{ slotId: 's1', cardId: 'a', quantity: 999 }],
      }),
    ).toEqual({ action: 'place' });
  });

  it('stacks onto the first pocket of that card that still has room', () => {
    expect(
      resolvePlacement({
        variantStacking: true,
        cardId: 'a',
        existing: [
          { slotId: 's1', cardId: 'a', quantity: 999 },
          { slotId: 's2', cardId: 'a', quantity: 4 },
        ],
      }),
    ).toEqual({ action: 'stack', slotId: 's2', newQuantity: 5 });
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
        { cardId: 'c1', variant: 'holofoil' },
        { cardId: 'c1', variant: 'reverseHolofoil' },
        { cardId: 'c2', variant: 'holofoil' },
        { cardId: 'c2', variant: 'reverseHolofoil' },
        { cardId: 'c3', variant: 'holofoil' },
        { cardId: 'c3', variant: 'reverseHolofoil' },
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
      fills: [{ cardId: 'c1', variant: 'normal' }],
    });
  });

  it('ignores owned variants of cards that are not in the binder', () => {
    const owned = new Map([['other', ['normal']]]);
    expect(planStackOff([s('a', 'c1', 'normal'), s('b', null, null)], owned)).toEqual({ fills: [] });
  });
});
