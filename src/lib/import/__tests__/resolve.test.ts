import {
  matchCardInSet,
  numberKey,
  planImport,
  resolveSetRef,
} from '../resolve';
import type { CardRef, SetRef } from '../resolve';
import { readFileSync } from 'fs';
import { join } from 'path';

const sets: SetRef[] = [
  { id: 'sv1', name: 'Scarlet & Violet', ptcgoCode: 'SVI' },
  { id: 'sv3', name: 'Obsidian Flames', ptcgoCode: 'OBF' },
  { id: 'cel25', name: 'Celebrations', ptcgoCode: 'CEL' },
  { id: 'cel25c', name: 'Celebrations: Classic Collection', ptcgoCode: 'CEL' },
];

describe('numberKey', () => {
  it('strips leading zeros and uppercases', () => {
    expect(numberKey('025')).toBe('25');
    expect(numberKey('25')).toBe('25');
    expect(numberKey('tg12')).toBe('TG12');
    expect(numberKey('0')).toBe('0');
    expect(numberKey('016')).toBe('16');
  });
});

describe('resolveSetRef', () => {
  it('matches ptcgo code case-insensitively', () => {
    expect(resolveSetRef({ setCode: 'svi', setName: null }, sets)?.id).toBe('sv1');
  });

  it('matches API id and set name via the name column', () => {
    expect(resolveSetRef({ setCode: null, setName: 'cel25' }, sets)?.id).toBe('cel25');
    expect(
      resolveSetRef({ setCode: null, setName: 'Obsidian Flames' }, sets)?.id,
    ).toBe('sv3');
    expect(
      resolveSetRef({ setCode: null, setName: 'Celebrations: Classic Collection' }, sets)
        ?.id,
    ).toBe('cel25c');
  });

  it('prefers set code over set name when both present', () => {
    expect(
      resolveSetRef({ setCode: 'OBF', setName: 'Scarlet & Violet' }, sets)?.id,
    ).toBe('sv3');
  });

  it('returns null when nothing matches', () => {
    expect(resolveSetRef({ setCode: 'ZZZ', setName: 'Unknown Set' }, sets)).toBeNull();
    expect(resolveSetRef({ setCode: null, setName: null }, sets)).toBeNull();
  });
});

const cards: CardRef[] = [
  { id: 'cel25-5', name: 'Pikachu', number: '5', variants: ['normal', 'reverseHolofoil'] },
  { id: 'cel25-11', name: 'Mew', number: '11', variants: ['holofoil'] },
  { id: 'cel25-11a', name: 'Mew (Alt)', number: '11a', variants: ['holofoil'] },
];

describe('matchCardInSet', () => {
  it('matches by normalized number', () => {
    const m = matchCardInSet({ name: null, number: '005', variantHint: null }, cards);
    expect(m).toEqual({ status: 'matched', card: cards[0], variant: 'normal' });
  });

  it('uses the variant hint only when the card has that variant', () => {
    const hinted = matchCardInSet(
      { name: null, number: '5', variantHint: 'reverseHolofoil' },
      cards,
    );
    expect(hinted).toMatchObject({ variant: 'reverseHolofoil' });
    const bogus = matchCardInSet(
      { name: null, number: '11', variantHint: 'reverseHolofoil' },
      cards,
    );
    expect(bogus).toMatchObject({ variant: 'holofoil' });
  });

  it('falls back to unique name match without a number', () => {
    expect(
      matchCardInSet({ name: 'Mew', number: null, variantHint: null }, cards),
    ).toMatchObject({ card: cards[1] });
  });

  it('reports no-card and ambiguous', () => {
    expect(
      matchCardInSet({ name: 'Missing', number: null, variantHint: null }, cards),
    ).toEqual({ status: 'no-card' });
    const dupes: CardRef[] = [
      { id: 'x-1', name: 'Twin', number: '1', variants: ['normal'] },
      { id: 'x-1b', name: 'Twin', number: '1', variants: ['normal'] },
    ];
    expect(
      matchCardInSet({ name: 'Twin', number: '1', variantHint: null }, dupes),
    ).toEqual({ status: 'ambiguous' });
  });

  it('disambiguates shared numbers by name', () => {
    const shared: CardRef[] = [
      { id: 'y-1', name: 'Alpha', number: '1', variants: ['normal'] },
      { id: 'y-1x', name: 'Beta', number: '01', variants: ['normal'] },
    ];
    expect(
      matchCardInSet({ name: 'Beta', number: '1', variantHint: null }, shared),
    ).toMatchObject({ card: shared[1] });
  });
});

describe('planImport', () => {
  const rows = [
    { cardId: 'a', variant: 'normal', quantity: 1 },
    { cardId: 'a', variant: 'holofoil', quantity: 1 },
    { cardId: 'a', variant: 'normal', quantity: 1 },
    { cardId: 'b', variant: 'normal', quantity: 1 },
  ];

  it('marks one owned entry per print, spares when the summed quantity is over 1', () => {
    const plan = planImport(rows, false, []);
    expect(plan.owned).toEqual([
      { cardId: 'a', variant: 'normal', spares: true },
      { cardId: 'a', variant: 'holofoil', spares: false },
      { cardId: 'b', variant: 'normal', spares: false },
    ]);
    expect(plan.sparesCount).toBe(1);
  });

  it('places one pocket per distinct print without stacking', () => {
    expect(planImport(rows, false, []).placements).toEqual([
      { cardId: 'a', variant: 'normal' },
      { cardId: 'a', variant: 'holofoil' },
      { cardId: 'b', variant: 'normal' },
    ]);
  });

  it('places one pocket per card with stacking, keeping other variants only in owned', () => {
    const plan = planImport(rows, true, []);
    expect(plan.placements).toEqual([
      { cardId: 'a', variant: 'normal' },
      { cardId: 'b', variant: 'normal' },
    ]);
    expect(plan.owned).toHaveLength(3);
  });

  it('skips prints already in the binder (importing the same file twice)', () => {
    const pockets = [
      { slotId: 's1', cardId: 'a', variant: 'normal' },
      { slotId: 's2', cardId: 'a', variant: 'holofoil' },
      { slotId: 's3', cardId: 'b', variant: 'normal' },
      { slotId: 's4', cardId: null, variant: null },
    ];
    expect(planImport(rows, false, pockets).placements).toEqual([]);
    expect(planImport(rows, true, pockets).placements).toEqual([]);
  });

  it('with stacking, a card already in the binder under any variant is not re-placed', () => {
    const pockets = [{ slotId: 's1', cardId: 'a', variant: 'holofoil' }];
    expect(planImport(rows, true, pockets).placements).toEqual([
      { cardId: 'b', variant: 'normal' },
    ]);
  });

  it('has no cap: quantity 5000 is one placement with spares', () => {
    const plan = planImport([{ cardId: 'a', variant: 'normal', quantity: 5000 }], false, []);
    expect(plan.placements).toEqual([{ cardId: 'a', variant: 'normal' }]);
    expect(plan.owned).toEqual([{ cardId: 'a', variant: 'normal', spares: true }]);
  });
});

describe('resolveSetRef against the catalogue snapshot', () => {
  const snapshot = JSON.parse(
    readFileSync(join(__dirname, '../__fixtures__', 'catalogue-snapshot.json'), 'utf8'),
  ) as { sets: SetRef[] };
  const resolveId = (setCode: string | null, setName: string | null) =>
    resolveSetRef({ setCode, setName }, snapshot.sets)?.id ?? null;

  it('resolves platform names through cleaning and aliases', () => {
    expect(resolveId(null, 'SV01: Scarlet & Violet Base Set')).toBe('sv01');
    expect(resolveId(null, 'ME: Mega Evolution Promo')).toBe('mep');
    expect(resolveId('me55c', '30th Celebration: Classic Collection')).toBe('30th-c');
    expect(resolveId('sv4pt5', 'Paldean Fates')).toBe('sv04.5');
    expect(resolveId('base1', 'Base')).toBe('base1');
    expect(resolveId('mee', 'Mega Evolution Energies')).toBe('mee');
    expect(resolveId(null, 'Aquapolis')).toBe('ecard2');
  });

  it('ignores a ptcgo code shared by two sets', () => {
    expect(resolveId('30C', null)).toBeNull();
  });

  it('returns null for a set the catalogue does not have', () => {
    expect(resolveId('mcd26', "McDonald's Collection 2026")).toBeNull();
  });
});
