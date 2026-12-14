import {
  VARIANT_BADGE_LABELS,
  binderBadges,
  orderOwnedVariants,
  pocketBadges,
  variantBadgeLabel,
} from '../badges';

describe('variantBadgeLabel', () => {
  it('uses the short label for a known variant and the key for an unknown one', () => {
    expect(variantBadgeLabel('reverseHolofoil')).toBe('RH');
    expect(variantBadgeLabel('pokeballHolo')).toBe('pokeballHolo');
  });
});

describe('pocketBadges', () => {
  const RH = 'reverseHolofoil';
  const badges = (placedVariant: string | null, ownedVariants: string[], stacking = true) =>
    pocketBadges({ placedVariant, baseVariant: 'normal', ownedVariants, stacking });

  it('gives a pocket holding only a non-base variant a plain badge', () => {
    expect(badges(RH, [RH])).toEqual(['RH']);
  });

  it('marks a non-base variant with + once the base print is in the pocket', () => {
    expect(badges(RH, ['normal', RH])).toEqual(['+RH']);
  });

  it('lists every non-base variant with + in owned order when the base is in the pocket', () => {
    expect(badges(RH, ['normal', RH, '1stEditionNormal'])).toEqual(['+RH', '+1st']);
  });

  it('keeps the placed label first when the base print is not owned', () => {
    expect(badges(RH, [RH, 'holofoil'])).toEqual(['RH', '+Holo']);
  });

  it('gives a placed base print no badge and + for the others', () => {
    expect(badges('normal', ['normal', RH])).toEqual(['+RH']);
  });

  it('puts a placed variant that is not owned first when the base is owned', () => {
    expect(badges(RH, ['normal', 'holofoil'])).toEqual(['+RH', '+Holo']);
  });

  it('with no placed variant, treats an owned base as the main card', () => {
    expect(badges(null, ['normal', RH])).toEqual(['+RH']);
    expect(badges(null, [RH, 'holofoil'])).toEqual(['+RH', '+Holo']);
  });

  it('counts only the placed variant when stacking is off', () => {
    expect(badges(RH, ['normal', RH], false)).toEqual(['RH']);
    expect(badges('normal', ['normal', RH], false)).toEqual([]);
    expect(badges('1stEditionNormal', [], false)).toEqual(['1st']);
  });

  it('drops + badges when nothing else is owned (checklist un-own)', () => {
    expect(badges(RH, [])).toEqual(['RH']);
  });

  it('uses the plain-label rule when the card has no base print', () => {
    expect(
      pocketBadges({ placedVariant: RH, baseVariant: null, ownedVariants: [RH, 'holofoil'], stacking: true }),
    ).toEqual(['RH', '+Holo']);
  });

  it('uses the raw key for unknown variants', () => {
    expect(badges('promoStamp', [], false)).toEqual(['promoStamp']);
  });

  it('exposes the verbatim label table', () => {
    expect(VARIANT_BADGE_LABELS.unlimitedHolofoil).toBe('Unl Holo');
  });
});

describe('orderOwnedVariants', () => {
  it('puts known variants in card order, then extras sorted', () => {
    const owned = new Set(['zzManual', 'reverseHolofoil', 'aaManual', 'normal']);
    expect(orderOwnedVariants(owned, ['normal', 'holofoil', 'reverseHolofoil'])).toEqual([
      'normal',
      'reverseHolofoil',
      'aaManual',
      'zzManual',
    ]);
  });

  it('returns an empty list when nothing is owned', () => {
    expect(orderOwnedVariants(undefined, ['normal'])).toEqual([]);
  });
});

describe('binderBadges', () => {
  const pocket = (slotId: string, cardId: string | null, variant: string | null) => ({
    slotId,
    cardId,
    variant,
    cardVariants: ['normal', 'reverseHolofoil'],
  });
  const owned = new Map([['c1', new Set(['normal', 'reverseHolofoil'])]]);

  it("gives stacked + badges only to the card's stack pocket; other copies show their own variant", () => {
    const result = binderBadges(
      [pocket('a', 'c1', 'normal'), pocket('e', null, null), pocket('b', 'c1', 'normal')],
      owned,
      true,
    );
    expect(result).toEqual(
      new Map([
        ['a', ['+RH']],
        ['e', []],
        ['b', []],
      ]),
    );
  });

  it('leaves out a variant that has its own pocket in the binder (e.g. mirror capture)', () => {
    const result = binderBadges(
      [pocket('a', 'c1', 'normal'), pocket('b', 'c1', 'reverseHolofoil')],
      owned,
      true,
    );
    expect(result).toEqual(new Map([['a', []], ['b', ['RH']]]));
  });

  it('still shows an owned variant that has no pocket in this binder', () => {
    const result = binderBadges([pocket('a', 'c1', 'normal')], owned, true);
    expect(result).toEqual(new Map([['a', ['+RH']]]));
  });

  it('gives the stack a plain badge when the base print has its own pocket (base not in the stack)', () => {
    const withHolo = new Map([['c1', new Set(['normal', 'reverseHolofoil', 'holofoil'])]]);
    const cardVariants = ['normal', 'holofoil', 'reverseHolofoil'];
    const result = binderBadges(
      [
        { slotId: 'a', cardId: 'c1', variant: 'reverseHolofoil', cardVariants },
        { slotId: 'b', cardId: 'c1', variant: 'normal', cardVariants },
      ],
      withHolo,
      true,
    );
    expect(result).toEqual(
      new Map([
        ['a', ['RH', '+Holo']],
        ['b', []],
      ]),
    );
  });

  it('gives no + badges anywhere with stacking off', () => {
    const result = binderBadges([pocket('a', 'c1', 'normal'), pocket('c', 'c1', 'reverseHolofoil')], owned, false);
    expect(result).toEqual(new Map([['a', []], ['c', ['RH']]]));
  });
});
