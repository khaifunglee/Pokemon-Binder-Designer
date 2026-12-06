import { KNOWN_VARIANTS } from '../../tcgdex/mappers';
import { VARIANT_BADGE_LABELS, orderOwnedVariants, pocketBadges } from '../badges';

/**
 * Step 4a badge rule (spec Badges section, changed 2026-12-06): the base print
 * is the pocket's main card and gets no badge; with the base in the pocket the
 * others show as "+X"; without it the placed variant shows plain first.
 */

const RH = 'reverseHolofoil';

describe('pocketBadges edge cases', () => {
  it('shows nothing for a base-print pocket with stacking off, whatever is owned', () => {
    expect(
      pocketBadges({ placedVariant: 'normal', baseVariant: 'normal', ownedVariants: ['normal', RH], stacking: false }),
    ).toEqual([]);
  });

  it('shows nothing for a null-variant pocket with stacking off', () => {
    expect(
      pocketBadges({ placedVariant: null, baseVariant: 'normal', ownedVariants: [RH], stacking: false }),
    ).toEqual([]);
  });

  it('shows "Normal" for a normal pocket when normal is not the base print (1st edition card)', () => {
    expect(
      pocketBadges({
        placedVariant: 'normal',
        baseVariant: '1stEditionNormal',
        ownedVariants: [],
        stacking: false,
      }),
    ).toEqual(['Normal']);
  });

  it('shows nothing for a base pocket with stacking on when only the base is owned', () => {
    expect(
      pocketBadges({ placedVariant: 'normal', baseVariant: 'normal', ownedVariants: ['normal'], stacking: true }),
    ).toEqual([]);
  });

  it('shows nothing for a base pocket with stacking on when nothing is owned (setting off)', () => {
    expect(
      pocketBadges({ placedVariant: 'normal', baseVariant: 'normal', ownedVariants: [], stacking: true }),
    ).toEqual([]);
  });

  it('labels a manual variant key with "+" when the base is in the pocket', () => {
    expect(
      pocketBadges({
        placedVariant: 'normal',
        baseVariant: 'normal',
        ownedVariants: ['normal', 'promoStamp'],
        stacking: true,
      }),
    ).toEqual(['+promoStamp']);
  });

  it('when the base is only owned (not placed), the placed RH still gets "+" (same as placed base)', () => {
    expect(
      pocketBadges({ placedVariant: RH, baseVariant: 'normal', ownedVariants: [RH, 'normal'], stacking: true }),
    ).toEqual(['+RH']);
  });
});

describe('VARIANT_BADGE_LABELS', () => {
  it.each(KNOWN_VARIANTS)('has a short label for known variant %s', (variant) => {
    expect(VARIANT_BADGE_LABELS[variant]).toEqual(expect.any(String));
  });

  it('gives every known variant a distinct label (React keys use the label)', () => {
    const labels = KNOWN_VARIANTS.map((v) => VARIANT_BADGE_LABELS[v]);
    expect(new Set(labels).size).toBe(labels.length);
  });
});

/** Every subset of KNOWN_VARIANTS, as owned lists in card order. */
function subsets(): string[][] {
  const all: string[][] = [];
  for (let mask = 0; mask < 1 << KNOWN_VARIANTS.length; mask++) {
    all.push(KNOWN_VARIANTS.filter((_, i) => (mask & (1 << i)) !== 0));
  }
  return all;
}

describe('pocketBadges invariants (exhaustive over known variants)', () => {
  const choices: (string | null)[] = [null, ...KNOWN_VARIANTS];
  const cases: { placed: string | null; base: string | null; owned: string[]; stacking: boolean }[] = [];
  for (const owned of subsets()) {
    for (const placed of choices) {
      for (const base of choices) {
        for (const stacking of [true, false]) cases.push({ placed, base, owned, stacking });
      }
    }
  }
  const run = (c: (typeof cases)[number]) =>
    pocketBadges({ placedVariant: c.placed, baseVariant: c.base, ownedVariants: c.owned, stacking: c.stacking });
  const label = (v: string) => VARIANT_BADGE_LABELS[v];

  it('never returns duplicate badges', () => {
    for (const c of cases) {
      const badges = run(c);
      if (new Set(badges).size !== badges.length) throw new Error(`duplicates for ${JSON.stringify(c)}`);
    }
  });

  it('with stacking off, shows only the placed variant, and nothing for the base print', () => {
    for (const c of cases.filter((x) => !x.stacking)) {
      const expected = c.placed === null || c.placed === c.base ? [] : [label(c.placed)];
      expect({ c, badges: run(c) }).toEqual({ c, badges: expected });
    }
  });

  it('with stacking on, shows one badge per variant in the pocket except the base', () => {
    for (const c of cases.filter((x) => x.stacking)) {
      const inPocket = new Set(c.owned);
      if (c.placed !== null) inPocket.add(c.placed);
      const expectedCount = inPocket.size - (c.base !== null && inPocket.has(c.base) ? 1 : 0);
      expect({ c, count: run(c).length }).toEqual({ c, count: expectedCount });
    }
  });

  it('never shows the base print as a badge while it is in the pocket', () => {
    for (const c of cases) {
      if (c.base === null) continue;
      const inPocket = c.placed === c.base || (c.stacking && c.owned.includes(c.base));
      if (!inPocket) continue;
      const badges = run(c);
      expect({ c, has: badges.includes(label(c.base)) || badges.includes(`+${label(c.base)}`) }).toEqual({
        c,
        has: false,
      });
    }
  });

  it('uses "+" on every badge when the base is in the pocket', () => {
    for (const c of cases) {
      if (c.base === null) continue;
      const inPocket = c.placed === c.base || (c.stacking && c.owned.includes(c.base));
      if (!inPocket) continue;
      expect({ c, plain: run(c).filter((b) => !b.startsWith('+')) }).toEqual({ c, plain: [] });
    }
  });

  it('without the base, the placed variant shows plain and first, every other badge with "+"', () => {
    for (const c of cases) {
      if (c.placed === null) continue;
      const baseInPocket =
        c.base !== null && (c.placed === c.base || (c.stacking && c.owned.includes(c.base)));
      if (baseInPocket) continue;
      const badges = run(c);
      expect({ c, first: badges[0] }).toEqual({ c, first: label(c.placed) });
      expect({ c, rest: badges.slice(1).filter((b) => !b.startsWith('+')) }).toEqual({ c, rest: [] });
    }
  });
});

describe('orderOwnedVariants edge cases', () => {
  it('returns only extras, sorted, for a card whose variants list is empty', () => {
    expect(orderOwnedVariants(new Set(['normal', 'holofoil']), [])).toEqual(['holofoil', 'normal']);
  });

  it('returns an empty list for an empty owned set', () => {
    expect(orderOwnedVariants(new Set(), ['normal'])).toEqual([]);
  });
});
