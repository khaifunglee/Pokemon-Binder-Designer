import {
  planStackOff,
  planStackOn,
  resolveDrop,
  resolvePlacement,
  type StackSlot,
} from '../stacking';

/**
 * Step 4a edge cases for variant stacking: placement, drag-merge and the
 * on/off planners, including round trips that apply each plan the way
 * stackingService does (clear freed pockets; fill the planned pockets, appending
 * pages for fills with no pocket).
 */

const pocket = (slotId: string, cardId: string | null, variant: string | null): StackSlot => ({
  slotId,
  cardId,
  variant,
});

describe('resolvePlacement edge cases', () => {
  const base = {
    stacking: true,
    placeMarksOwned: true,
    targetSlotId: 't',
    cardId: 'c1',
    variant: 'reverseHolofoil',
    binderPockets: [] as StackSlot[],
    printPlacedElsewhere: false,
  };

  it('stacks onto the tapped pocket itself when it holds another variant of the card', () => {
    expect(
      resolvePlacement({ ...base, binderPockets: [pocket('t', 'c1', 'normal')] }),
    ).toEqual({ action: 'stack', slotId: 't' });
  });

  it('stacks even when placing does not mark owned (the caller owns the variant anyway)', () => {
    expect(
      resolvePlacement({
        ...base,
        placeMarksOwned: false,
        binderPockets: [pocket('a', 'c1', 'normal'), pocket('t', null, null)],
      }),
    ).toEqual({ action: 'stack', slotId: 'a' });
  });

  it('skips a null-variant pocket and stacks onto the first pocket with a known other variant', () => {
    expect(
      resolvePlacement({
        ...base,
        binderPockets: [pocket('a', 'c1', null), pocket('b', 'c1', 'holofoil'), pocket('t', null, null)],
      }),
    ).toEqual({ action: 'stack', slotId: 'b' });
  });

  it('places a copy when the print is already in the binder even if other variants sit earlier', () => {
    expect(
      resolvePlacement({
        ...base,
        binderPockets: [
          pocket('a', 'c1', 'normal'),
          pocket('b', 'c1', 'reverseHolofoil'),
          pocket('t', null, null),
        ],
        printPlacedElsewhere: true,
      }),
    ).toEqual({ action: 'place', slotId: 't', markOwned: true, markSpares: true });
  });

  it('ignores other cards that share the variant', () => {
    expect(
      resolvePlacement({
        ...base,
        binderPockets: [pocket('a', 'c2', 'reverseHolofoil'), pocket('t', null, null)],
      }),
    ).toEqual({ action: 'place', slotId: 't', markOwned: true, markSpares: false });
  });

  it('places an unknown/manual variant key and stacks it like any other variant', () => {
    expect(
      resolvePlacement({
        ...base,
        variant: 'promoStamp',
        binderPockets: [pocket('a', 'c1', 'normal'), pocket('t', null, null)],
      }),
    ).toEqual({ action: 'stack', slotId: 'a' });
  });

  it('never stacks when stacking is off, even onto the tapped pocket', () => {
    expect(
      resolvePlacement({ ...base, stacking: false, binderPockets: [pocket('t', 'c1', 'normal')] }),
    ).toEqual({ action: 'place', slotId: 't', markOwned: true, markSpares: false });
  });

  it('sets spares from printPlacedElsewhere with stacking off (a copy in another binder)', () => {
    expect(
      resolvePlacement({ ...base, stacking: false, printPlacedElsewhere: true }),
    ).toEqual({ action: 'place', slotId: 't', markOwned: true, markSpares: true });
  });
});

describe('resolveDrop edge cases', () => {
  const at = (cardId: string | null, variant: string | null) => ({ cardId, variant });

  it('swaps two empty pockets', () => {
    expect(resolveDrop({ stacking: true, source: at(null, null), target: at(null, null) })).toBe('swap');
  });

  it('swaps the same card when both variants are unknown', () => {
    expect(resolveDrop({ stacking: true, source: at('c1', null), target: at('c1', null) })).toBe('swap');
  });

  it('swaps different cards that share a variant', () => {
    expect(
      resolveDrop({ stacking: true, source: at('c1', 'normal'), target: at('c2', 'normal') }),
    ).toBe('swap');
  });

  it('merges a manual variant key onto a known one of the same card', () => {
    expect(
      resolveDrop({ stacking: true, source: at('c1', 'promoStamp'), target: at('c1', 'normal') }),
    ).toBe('merge');
  });

  it('is symmetric: dragging the base onto a reverse holo merges too', () => {
    expect(
      resolveDrop({ stacking: true, source: at('c1', 'normal'), target: at('c1', 'reverseHolofoil') }),
    ).toBe('merge');
  });
});

describe('planStackOn edge cases', () => {
  it('returns an empty plan for an empty binder', () => {
    expect(planStackOn([])).toEqual({ clears: [], ownVariants: [] });
  });

  it('lists a merged variant once even when several pockets of it are cleared', () => {
    expect(
      planStackOn([
        pocket('a', 'c1', 'normal'),
        pocket('b', 'c1', 'holofoil'),
        pocket('c', 'c1', 'holofoil'),
      ]),
    ).toEqual({ clears: ['b', 'c'], ownVariants: [{ cardId: 'c1', variant: 'holofoil' }] });
  });

  it('keeps every copy of the keeper variant, wherever it sits', () => {
    expect(
      planStackOn([
        pocket('a', 'c1', 'normal'),
        pocket('b', 'c1', 'holofoil'),
        pocket('c', 'c1', 'normal'),
      ]).clears,
    ).toEqual(['b']);
  });

  it('handles several cards independently', () => {
    expect(
      planStackOn([
        pocket('a', 'c1', 'holofoil'),
        pocket('b', 'c2', 'normal'),
        pocket('c', 'c1', 'normal'),
        pocket('d', 'c2', 'reverseHolofoil'),
      ]),
    ).toEqual({
      clears: ['c', 'd'],
      ownVariants: [
        { cardId: 'c1', variant: 'normal' },
        { cardId: 'c2', variant: 'reverseHolofoil' },
      ],
    });
  });

  it('leaves a binder holding only null-variant pockets alone', () => {
    expect(planStackOn([pocket('a', 'c1', null), pocket('b', 'c1', null)])).toEqual({
      clears: [],
      ownVariants: [],
    });
  });
});

describe('planStackOff edge cases', () => {
  it('fills a missing variant once, even when the held variant has several copies', () => {
    const owned = new Map([['c1', ['normal', 'reverseHolofoil']]]);
    expect(
      planStackOff([pocket('a', 'c1', 'normal'), pocket('b', 'c1', 'normal')], owned),
    ).toEqual({ fills: [{ cardId: 'c1', variant: 'reverseHolofoil', slotId: null }] });
  });

  it('gives a card in the binder but with nothing owned no fills', () => {
    expect(planStackOff([pocket('a', 'c1', 'normal')], new Map())).toEqual({ fills: [] });
  });

  it('fills an owned manual variant key', () => {
    const owned = new Map([['c1', ['normal', 'promoStamp']]]);
    expect(planStackOff([pocket('a', 'c1', 'normal')], owned)).toEqual({
      fills: [{ cardId: 'c1', variant: 'promoStamp', slotId: null }],
    });
  });

  it('orders fills by the first appearance of the card, not by map order', () => {
    const owned = new Map([
      ['c2', ['normal', 'holofoil']],
      ['c1', ['normal', 'holofoil']],
    ]);
    expect(
      planStackOff([pocket('a', 'c1', 'normal'), pocket('b', 'c2', 'normal')], owned).fills,
    ).toEqual([
      { cardId: 'c1', variant: 'holofoil', slotId: null },
      { cardId: 'c2', variant: 'holofoil', slotId: null },
    ]);
  });

  it('is bounded by the owned variant count, never by copies or pockets', () => {
    const variants = [
      'normal',
      'holofoil',
      'reverseHolofoil',
      '1stEditionNormal',
      '1stEditionHolofoil',
      'unlimited',
      'unlimitedHolofoil',
    ];
    const copies = Array.from({ length: 500 }, (_, i) => pocket(`s${i}`, 'c1', 'normal'));
    const fills = planStackOff(copies, new Map([['c1', variants]])).fills;
    expect(fills).toHaveLength(variants.length - 1);
  });
});

/** Applies plans the way stackingService does, so round trips can be checked purely. */
class SimBinder {
  slots: StackSlot[];
  owned: Map<string, string[]>;
  private nextId = 0;

  constructor(
    slots: StackSlot[],
    owned: Record<string, string[]>,
    private readonly slotsPerPage = 4,
  ) {
    this.slots = slots.map((s) => ({ ...s }));
    this.owned = new Map(Object.entries(owned).map(([k, v]) => [k, [...v]]));
  }

  stackOn(): number {
    const plan = planStackOn(this.slots);
    const cleared = new Set(plan.clears);
    for (const slot of this.slots) {
      if (cleared.has(slot.slotId)) {
        slot.cardId = null;
        slot.variant = null;
      }
    }
    for (const own of plan.ownVariants) {
      const list = this.owned.get(own.cardId) ?? [];
      if (!list.includes(own.variant)) list.push(own.variant);
      this.owned.set(own.cardId, list);
    }
    return plan.clears.length;
  }

  stackOff(): number {
    // Like loadOwnedVariantsByCard: only cards placed in this binder.
    const placed = new Set(this.slots.map((s) => s.cardId).filter((id): id is string => id !== null));
    const ownedHere = new Map([...this.owned].filter(([cardId]) => placed.has(cardId)));
    const { fills } = planStackOff(this.slots, ownedHere);
    const appended: StackSlot[] = [];
    const needed = fills.filter((fill) => fill.slotId === null).length;
    while (appended.length < needed) {
      for (let i = 0; i < this.slotsPerPage; i++) {
        appended.push(pocket(`new${this.nextId++}`, null, null));
      }
    }
    this.slots.push(...appended);
    let next = 0;
    for (const fill of fills) {
      const target =
        fill.slotId === null ? appended[next++] : this.slots.find((s) => s.slotId === fill.slotId);
      if (!target) throw new Error(`unknown slot ${fill.slotId}`);
      target.cardId = fill.cardId;
      target.variant = fill.variant;
    }
    return fills.length;
  }

  prints(): Set<string> {
    return new Set(
      this.slots.filter((s) => s.cardId !== null).map((s) => `${s.cardId}:${s.variant}`),
    );
  }

  filled(): number {
    return this.slots.filter((s) => s.cardId !== null).length;
  }
}

describe('stacking round trips', () => {
  const start = () =>
    new SimBinder(
      [
        pocket('a', 'c1', 'normal'),
        pocket('b', 'c1', 'reverseHolofoil'),
        pocket('c', 'c2', 'holofoil'),
        pocket('d', 'c1', 'normal'),
        pocket('e', 'c3', null),
        pocket('f', null, null),
        pocket('g', 'c2', 'normal'),
        pocket('h', null, null),
      ],
      { c1: ['normal'], c2: ['holofoil', 'normal', 'reverseHolofoil'], c3: ['normal'] },
    );

  it('turning stacking on twice frees pockets only once', () => {
    const binder = start();
    expect(binder.stackOn()).toBe(2);
    expect(binder.stackOn()).toBe(0);
  });

  it('turning stacking off twice fills pockets only once', () => {
    const binder = start();
    binder.stackOff();
    expect(binder.stackOff()).toBe(0);
  });

  it('on -> off loses no variant that was in the binder and owns every merged one', () => {
    const binder = start();
    const before = binder.prints();
    binder.stackOn();
    binder.stackOff();
    for (const print of before) {
      if (print.endsWith(':null')) continue;
      expect(binder.prints()).toContain(print);
    }
    expect(binder.owned.get('c1')).toEqual(expect.arrayContaining(['normal', 'reverseHolofoil']));
  });

  it('repeated on/off cycles do not grow the binder after the first cycle', () => {
    const binder = start();
    binder.stackOn();
    binder.stackOff();
    const sizeAfterFirstCycle = binder.slots.length;
    const filledAfterFirstCycle = binder.filled();
    for (let i = 0; i < 5; i++) {
      binder.stackOn();
      binder.stackOff();
    }
    expect(binder.slots.length).toBe(sizeAfterFirstCycle);
    expect(binder.filled()).toBe(filledAfterFirstCycle);
  });

  it('after one full cycle, every later "on" leaves the same number of filled pockets', () => {
    // The first cycle may add pockets (c3's owned normal gets one beside its
    // null-variant pocket), so stability is checked from the second "on".
    const binder = start();
    binder.stackOn();
    binder.stackOff();
    binder.stackOn();
    const filledAfterOn = binder.filled();
    binder.stackOff();
    binder.stackOn();
    expect(binder.filled()).toBe(filledAfterOn);
  });

  it('keeps a null-variant pocket through every transition', () => {
    const binder = start();
    binder.stackOn();
    binder.stackOff();
    binder.stackOn();
    expect(binder.slots.find((s) => s.slotId === 'e')).toEqual(pocket('e', 'c3', null));
  });

  it('keeps a card in its pocket through on -> off -> on when empty pockets sit before it', () => {
    // Off fills the next empty pocket AFTER the card, never an earlier one, so
    // the next on still keeps the card's front-most pocket.
    const binder = new SimBinder(
      [
        pocket('x', null, null),
        pocket('y', null, null),
        pocket('a', 'c1', 'normal'),
        pocket('b', 'c1', 'reverseHolofoil'),
      ],
      { c1: ['normal', 'reverseHolofoil'] },
    );
    binder.stackOn();
    binder.stackOff();
    expect(binder.slots.find((s) => s.slotId === 'x')).toMatchObject({ cardId: null });
    expect(binder.slots.find((s) => s.slotId === 'b')).toMatchObject({ cardId: 'c1', variant: 'reverseHolofoil' });
    binder.stackOn();
    expect(binder.slots.find((s) => s.slotId === 'a')).toMatchObject({ cardId: 'c1', variant: 'normal' });
    expect(binder.slots.find((s) => s.slotId === 'x')).toMatchObject({ cardId: null });
  });

  it('unstacks into the next empty pockets after the card, skipping ones taken by an earlier card', () => {
    const plan = planStackOff(
      [
        pocket('e0', null, null),
        pocket('a', 'c1', 'normal'),
        pocket('e1', null, null),
        pocket('b', 'c2', 'normal'),
        pocket('e2', null, null),
        pocket('e3', null, null),
      ],
      new Map([
        ['c1', ['normal', 'holofoil', 'reverseHolofoil']],
        ['c2', ['normal', 'holofoil']],
      ]),
    );
    expect(plan.fills).toEqual([
      { cardId: 'c1', variant: 'holofoil', slotId: 'e1' },
      { cardId: 'c1', variant: 'reverseHolofoil', slotId: 'e2' },
      { cardId: 'c2', variant: 'holofoil', slotId: 'e3' },
    ]);
  });

  it('asks for new pockets at the end when no empty pocket follows the card', () => {
    const plan = planStackOff(
      [pocket('e0', null, null), pocket('a', 'c1', 'normal')],
      new Map([['c1', ['normal', 'holofoil']]]),
    );
    expect(plan.fills).toEqual([{ cardId: 'c1', variant: 'holofoil', slotId: null }]);
  });

  it('anchors on the first pocket with a variant, not an earlier null-variant pocket', () => {
    const plan = planStackOff(
      [pocket('n', 'c1', null), pocket('e0', null, null), pocket('a', 'c1', 'normal'), pocket('e1', null, null)],
      new Map([['c1', ['normal', 'holofoil']]]),
    );
    expect(plan.fills).toEqual([{ cardId: 'c1', variant: 'holofoil', slotId: 'e1' }]);
  });
});
