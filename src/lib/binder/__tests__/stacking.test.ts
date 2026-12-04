import { planConsolidate, planStackOn, planUnstack, resolvePlacement } from '../stacking';
import type { StackSlotState } from '../stacking';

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

function slot(
  slotId: string,
  cardId: string | null,
  quantity = 1,
  opts: Partial<StackSlotState> = {},
): StackSlotState {
  return { slotId, cardId, quantity, variant: 'normal', condition: null, ...opts };
}

describe('planConsolidate', () => {
  it('combines duplicates into the earliest pocket, summing quantities', () => {
    const plan = planConsolidate([
      slot('s1', 'a', 2),
      slot('s2', 'b'),
      slot('s3', 'a', 1),
      slot('s4', null),
      slot('s5', 'a', 3),
    ]);
    expect(plan.updates).toEqual([{ slotId: 's1', quantity: 6 }]);
    expect(plan.clears).toEqual(['s3', 's5']);
  });

  it('skips cards without duplicates', () => {
    const plan = planConsolidate([slot('s1', 'a'), slot('s2', null), slot('s3', 'b')]);
    expect(plan).toEqual({ updates: [], clears: [] });
  });
});

describe('planUnstack', () => {
  it('splits stacks into singles with overflow copies', () => {
    const plan = planUnstack([
      slot('s1', 'a', 3, { variant: 'holofoil', condition: 'NM' }),
      slot('s2', 'b', 1),
      slot('s3', 'c', 2),
    ]);
    expect(plan.updates).toEqual([
      { slotId: 's1', quantity: 1 },
      { slotId: 's3', quantity: 1 },
    ]);
    expect(plan.overflow).toEqual([
      { cardId: 'a', variant: 'holofoil', condition: 'NM' },
      { cardId: 'a', variant: 'holofoil', condition: 'NM' },
      { cardId: 'c', variant: 'normal', condition: null },
    ]);
  });
});

describe('planConsolidate — edge cases', () => {
  it('returns an empty plan for an empty binder', () => {
    expect(planConsolidate([])).toEqual({ updates: [], clears: [] });
  });

  it('consolidates every duplicated card, in order of first appearance', () => {
    const plan = planConsolidate([
      slot('s1', 'b'),
      slot('s2', 'a'),
      slot('s3', 'b', 2),
      slot('s4', 'a'),
    ]);
    expect(plan.updates).toEqual([
      { slotId: 's1', quantity: 3 },
      { slotId: 's2', quantity: 2 },
    ]);
    expect(plan.clears).toEqual(['s3', 's4']);
  });

  it('stacks pockets of the same card even when their variants differ', () => {
    // Variant stacking means one pocket per card, matching resolvePlacement (card id only).
    const plan = planConsolidate([
      slot('s1', 'a', 1, { variant: 'normal' }),
      slot('s2', 'a', 1, { variant: 'reverseHolofoil' }),
    ]);
    expect(plan).toEqual({ updates: [{ slotId: 's1', quantity: 2 }], clears: ['s2'] });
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

  it('consolidates up to exactly 999', () => {
    const plan = planConsolidate([slot('s1', 'a', 500), slot('s2', 'a', 499)]);
    expect(plan).toEqual({ updates: [{ slotId: 's1', quantity: 999 }], clears: ['s2'] });
  });

  it('leaves duplicates that would push a stack past 999 in their own pockets', () => {
    const plan = planConsolidate([
      slot('s1', 'a', 600),
      slot('s2', 'a', 500),
      slot('s3', 'a', 399),
      slot('s4', 'a', 1),
    ]);
    expect(plan).toEqual({ updates: [{ slotId: 's1', quantity: 999 }], clears: ['s3'] });
  });

  it('makes no change when no duplicate fits into the first pocket', () => {
    const plan = planConsolidate([slot('s1', 'a', 999), slot('s2', 'a', 1)]);
    expect(plan).toEqual({ updates: [], clears: [] });
  });

  it('caps unstack overflow at 998 copies per pocket for oversized rows', () => {
    // 5000, not MAX_SAFE_INTEGER: an uncapped loop over that would hang the suite.
    const plan = planUnstack([slot('s1', 'a', 5000), slot('s2', 'b', 3)]);
    expect(plan.updates).toEqual([
      { slotId: 's1', quantity: 4002 },
      { slotId: 's2', quantity: 1 },
    ]);
    expect(plan.overflow.filter((copy) => copy.cardId === 'a')).toHaveLength(998);
    expect(plan.overflow.filter((copy) => copy.cardId === 'b')).toHaveLength(2);
  });

  it('keeps the copies that do not get their own pocket in the original pocket', () => {
    const big = planUnstack([slot('s1', 'a', 1500)]);
    expect(big.updates).toEqual([{ slotId: 's1', quantity: 502 }]);
    expect(big.overflow).toHaveLength(998);

    const small = planUnstack([slot('s1', 'a', 5)]);
    expect(small.updates).toEqual([{ slotId: 's1', quantity: 1 }]);
    expect(small.overflow).toHaveLength(4);
  });
});

describe('planUnstack — edge cases', () => {
  it('returns an empty plan when nothing is stacked', () => {
    expect(planUnstack([slot('s1', 'a'), slot('s2', null, 3)])).toEqual({
      updates: [],
      overflow: [],
    });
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
