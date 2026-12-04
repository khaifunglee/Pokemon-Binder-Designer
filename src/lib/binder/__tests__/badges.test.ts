import { VARIANT_BADGE_LABELS, pocketBadges } from '../badges';

describe('pocketBadges', () => {
  it('badges the placed variant unless it is the base print', () => {
    expect(
      pocketBadges({ placedVariant: '1stEditionNormal', baseVariant: 'normal', ownedVariants: [], stacking: false }),
    ).toEqual(['1st']);
    expect(
      pocketBadges({ placedVariant: 'normal', baseVariant: 'normal', ownedVariants: ['reverseHolofoil'], stacking: false }),
    ).toEqual([]);
  });

  it('with stacking, adds + badges for other owned variants, never the base or placed one', () => {
    expect(
      pocketBadges({
        placedVariant: '1stEditionNormal',
        baseVariant: 'normal',
        ownedVariants: ['normal', '1stEditionNormal', 'reverseHolofoil'],
        stacking: true,
      }),
    ).toEqual(['1st', '+RH']);
  });

  it('drops + badges when nothing else is owned (checklist un-own)', () => {
    expect(
      pocketBadges({ placedVariant: 'reverseHolofoil', baseVariant: 'normal', ownedVariants: [], stacking: true }),
    ).toEqual(['RH']);
  });

  it('uses the raw key for unknown variants', () => {
    expect(
      pocketBadges({ placedVariant: 'promoStamp', baseVariant: 'normal', ownedVariants: [], stacking: false }),
    ).toEqual(['promoStamp']);
  });

  it('exposes the verbatim label table', () => {
    expect(VARIANT_BADGE_LABELS.unlimitedHolofoil).toBe('Unl Holo');
  });
});
