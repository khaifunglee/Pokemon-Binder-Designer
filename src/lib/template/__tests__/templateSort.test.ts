import type { OrganizeSlot } from '../../binder/organize';
import type { SortableEntry } from '../../binder/sort';
import type { SortStrategy } from '../../../db/schema';
import type { PocketKey } from '../pockets';
import { templateSortSequence } from '../templateSort';

function filled(
  slotId: string,
  cardId: string,
  variant: string | null = null,
  partial: Partial<Omit<SortableEntry, 'slotId' | 'cardId'>> = {},
): OrganizeSlot {
  return {
    slotId,
    contents: { cardId, variant, condition: null },
    sortable: {
      cardId,
      cardName: cardId,
      number: '1',
      setId: 'sv1',
      setReleaseDate: '2023/03/31',
      types: [],
      nationalPokedexNumbers: [],
      rarity: null,
      supertype: 'Pokémon',
      ...partial,
    },
  };
}

function empty(slotId: string): OrganizeSlot {
  return { slotId, contents: null, sortable: null };
}

const key = (cardId: string, variant: string | null = null): PocketKey => ({ kind: 'card', cardId, variant });
const slotIds = (seq: readonly (SortableEntry | null)[]) => seq.map((e) => e?.slotId ?? null);
const ctx = { slotsPerPage: 3 };

describe('templateSortSequence', () => {
  it('master-set is the natural order with extras last', () => {
    const slots = [filled('s-extra', 'x'), filled('s-b', 'b'), filled('s-a', 'a')];
    const result = templateSortSequence(slots, [key('a'), key('b'), key('x')], 'master-set', ctx);
    expect(slotIds(result.sequence)).toEqual(['s-a', 's-b', 's-extra']);
    expect(result.groups).toEqual([]);
  });

  it('out-of-scope and duplicate pockets go last in current order', () => {
    const slots = [
      filled('s-gone', 'gone'),
      filled('s-b', 'b'),
      filled('s-a1', 'a'),
      filled('s-a2', 'a'),
      filled('s-old', 'old'),
    ];
    const result = templateSortSequence(slots, [key('a'), key('b')], 'master-set', ctx);
    expect(slotIds(result.sequence)).toEqual(['s-a1', 's-b', 's-gone', 's-a2', 's-old']);
  });

  it('treats a different variant of a natural card as out of scope', () => {
    const slots = [filled('s-holo', 'a', 'holofoil'), filled('s-normal', 'a', 'normal')];
    const result = templateSortSequence(slots, [key('a', 'normal')], 'master-set', ctx);
    expect(slotIds(result.sequence)).toEqual(['s-normal', 's-holo']);
  });

  it('empty slots are packed out', () => {
    const slots = [filled('s-a', 'a'), empty('gap'), filled('s-b', 'b'), empty('tail')];
    for (const strategy of ['master-set', 'pokedex'] as const) {
      const result = templateSortSequence(slots, [key('a'), key('b')], strategy, ctx);
      expect(slotIds(result.sequence)).toEqual(['s-a', 's-b']);
    }
  });

  it('grouped sorts cover owned and missing alike with page padding', () => {
    // Ownership is not part of the input: every filled pocket sorts the same way.
    const slots = [
      filled('s-r1', 'r1', null, { rarity: 'Rare' }),
      filled('s-c1', 'c1', null, { rarity: 'Common' }),
      filled('s-r2', 'r2', null, { rarity: 'Rare', number: '2' }),
      filled('s-c2', 'c2', null, { rarity: 'Common', number: '2' }),
    ];
    const natural = [key('r1'), key('c1'), key('r2'), key('c2')];
    const result = templateSortSequence(slots, natural, 'rarity', ctx);
    expect(slotIds(result.sequence)).toEqual(['s-c1', 's-c2', null, 's-r1', 's-r2']);
    expect(result.groups).toEqual([
      { key: 'common', start: 0, end: 2 },
      { key: 'rare', start: 3, end: 5 },
    ]);
  });

  it('appends out-of-scope pockets right after a grouped sequence', () => {
    const slots = [filled('s-out', 'out', null, { rarity: 'Common' }), filled('s-a', 'a', null, { rarity: 'Rare' })];
    const result = templateSortSequence(slots, [key('a')], 'rarity', ctx);
    expect(slotIds(result.sequence)).toEqual(['s-a', 's-out']);
  });

  it('every filled slot appears exactly once', () => {
    const slots = [
      filled('s1', 'a', null, { rarity: 'Rare', types: ['Fire'], nationalPokedexNumbers: [4] }),
      empty('e1'),
      filled('s2', 'b', null, { rarity: 'Common', types: ['Water'], nationalPokedexNumbers: [7] }),
      filled('s3', 'a', null, { rarity: 'Rare', types: ['Fire'], nationalPokedexNumbers: [4] }),
      filled('s4', 'gone', null, { supertype: 'Trainer' }),
      empty('e2'),
      filled('s5', 'c', null, {
        rarity: 'Ultra Rare',
        types: ['Grass'],
        nationalPokedexNumbers: [1],
        colour: { group: 'green', hue: 120, lightness: 0.5 },
      }),
    ];
    const natural = [key('c'), key('b'), key('a')];
    const strategies: Exclude<SortStrategy, 'custom'>[] = [
      'master-set',
      'pokedex',
      'energy-type',
      'colour-gradient',
      'rarity',
    ];
    for (const strategy of strategies) {
      const ids = slotIds(templateSortSequence(slots, natural, strategy, ctx).sequence).filter(
        (id): id is string => id !== null,
      );
      expect([...ids].sort()).toEqual(['s1', 's2', 's3', 's4', 's5']);
    }
  });
});
