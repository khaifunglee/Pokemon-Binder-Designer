import {
  missingPocketKeys,
  naturalPocketKeys,
  outOfScopeIndexes,
  pocketKeyId,
  slotToPocketKey,
  withExtras,
  type PocketKey,
  type ScopeCard,
} from '../pockets';
import { buildSpeciesIndex } from '../species';

function card(overrides: Partial<ScopeCard> & { id: string }): ScopeCard {
  return {
    name: 'Pikachu',
    supertype: 'Pokémon',
    dexIds: [25],
    releaseDate: '2020-01-01',
    setId: 's',
    number: '1',
    variants: ['normal'],
    illustrator: null,
    ...overrides,
  };
}

const emptySpecies = buildSpeciesIndex([]);
const ids = (keys: PocketKey[]) => keys.map(pocketKeyId);

describe('pocketKeyId', () => {
  it('encodes card, dex and none keys', () => {
    expect(pocketKeyId({ kind: 'card', cardId: 'x-1', variant: null })).toBe('c:x-1:*');
    expect(pocketKeyId({ kind: 'card', cardId: 'x-1', variant: 'holo' })).toBe('c:x-1:holo');
    expect(pocketKeyId({ kind: 'dex', dex: 25 })).toBe('d:25');
    expect(pocketKeyId({ kind: 'none' })).toBe('none');
  });
});

describe('slotToPocketKey', () => {
  it('maps by scope type', () => {
    const slot = { cardId: 'x-1', variant: 'holo', dexNumber: 25 };
    expect(slotToPocketKey(slot, 'pokedex')).toEqual({ kind: 'dex', dex: 25 });
    expect(slotToPocketKey(slot, 'set')).toEqual({ kind: 'card', cardId: 'x-1', variant: 'holo' });
    expect(slotToPocketKey({ cardId: null, variant: null, dexNumber: null }, 'artist')).toEqual({
      kind: 'none',
    });
    expect(slotToPocketKey({ cardId: 'x-1', variant: null, dexNumber: null }, 'pokedex')).toEqual({
      kind: 'none',
    });
  });
});

describe('naturalPocketKeys', () => {
  const setCards = [
    card({ id: 's-2', number: '2' }),
    card({ id: 's-1', number: '1', variants: ['normal', 'reverseHolofoil'] }),
    card({ id: 's-3', number: '3', variants: [] }),
  ];

  it('set complete: one any-variant key per card in collector order', () => {
    const keys = naturalPocketKeys({ type: 'set', setId: 's', mode: 'complete' }, setCards, emptySpecies);
    expect(ids(keys)).toEqual(['c:s-1:*', 'c:s-2:*', 'c:s-3:*']);
  });

  it('set master: one key per variant, empty variants gives one any key', () => {
    const keys = naturalPocketKeys({ type: 'set', setId: 's', mode: 'master' }, setCards, emptySpecies);
    expect(ids(keys)).toEqual([
      'c:s-1:normal',
      'c:s-1:reverseHolofoil',
      'c:s-2:normal',
      'c:s-3:*',
    ]);
  });

  it('orders collector numbers like compareCollectorNumbers', () => {
    const cards = ['TG01', '10', '2', '1'].map((n) => card({ id: `s-${n}`, number: n }));
    const keys = naturalPocketKeys({ type: 'set', setId: 's', mode: 'complete' }, cards, emptySpecies);
    expect(ids(keys)).toEqual(['c:s-1:*', 'c:s-2:*', 'c:s-10:*', 'c:s-TG01:*']);
  });

  it('pokedex: ascending, skipping numbers with no cards', () => {
    const species = buildSpeciesIndex([
      card({ id: 'p-3', dexIds: [3] }),
      card({ id: 'p-1', dexIds: [1] }),
    ]);
    const keys = naturalPocketKeys({ type: 'pokedex', from: 1, to: 3 }, [], species);
    expect(keys).toEqual([
      { kind: 'dex', dex: 1 },
      { kind: 'dex', dex: 3 },
    ]);
  });

  it('artist: release date, set, number; merged spellings both match', () => {
    const cards = [
      card({ id: 'new-1', setId: 'new', releaseDate: '2022-01-01', illustrator: 'Miki Tanaka' }),
      card({ id: 'old-9', setId: 'old', releaseDate: '2019-01-01', number: '9', illustrator: 'MikiTanaka' }),
      card({ id: 'old-2', setId: 'old', releaseDate: '2019-01-01', number: '2', illustrator: 'Miki Tanaka / Other' }),
      card({ id: 'other', illustrator: 'Someone Else' }),
    ];
    const keys = naturalPocketKeys({ type: 'artist', artist: 'Miki Tanaka', extras: [] }, cards, emptySpecies);
    expect(ids(keys)).toEqual(['c:old-2:*', 'c:old-9:*', 'c:new-1:*']);
  });
});

describe('missingPocketKeys and outOfScopeIndexes', () => {
  const natural: PocketKey[] = [
    { kind: 'card', cardId: 'a', variant: 'normal' },
    { kind: 'card', cardId: 'b', variant: 'normal' },
    { kind: 'card', cardId: 'c', variant: 'normal' },
  ];

  it('returns only new keys in natural order', () => {
    const existing: PocketKey[] = [natural[1], { kind: 'none' }];
    expect(ids(missingPocketKeys(existing, natural))).toEqual(['c:a:normal', 'c:c:normal']);
  });

  it('flags a removed variant and a none key', () => {
    const existing: PocketKey[] = [
      natural[0],
      { kind: 'card', cardId: 'b', variant: 'holo' },
      { kind: 'none' },
      { kind: 'none' },
    ];
    expect([...outOfScopeIndexes(existing, natural)]).toEqual([1, 2, 3]);
  });
});

describe('pokemon scope keys and withExtras', () => {
  const pokemonCards = [
    card({ id: 'a', releaseDate: '2020-01-01', variants: ['normal', 'holofoil'] }),
    card({ id: 'b', name: 'Pikachu & Eevee-GX', releaseDate: '2018-01-01', dexIds: [25, 133], variants: [] }),
  ];
  const species = buildSpeciesIndex(pokemonCards);

  it('complete: one any-variant key per card, earliest print first', () => {
    const keys = naturalPocketKeys({ type: 'pokemon', dex: 25, mode: 'complete', extras: [] }, pokemonCards, species);
    expect(ids(keys)).toEqual(['c:b:*', 'c:a:*']);
  });

  it('master: one key per variant, and any-variant for a card with none', () => {
    const keys = naturalPocketKeys({ type: 'pokemon', dex: 25, mode: 'master', extras: [] }, pokemonCards, species);
    expect(ids(keys)).toEqual(['c:b:*', 'c:a:normal', 'c:a:holofoil']);
  });

  it('a TAG TEAM card counts for each of its Pokémon', () => {
    const keys = naturalPocketKeys({ type: 'pokemon', dex: 133, mode: 'complete', extras: [] }, pokemonCards, species);
    expect(ids(keys)).toEqual(['c:b:*']);
  });

  it('ignores extras: withExtras adds them', () => {
    const scope = { type: 'pokemon' as const, dex: 25, mode: 'complete' as const, extras: [{ cardId: 'z', variant: null }] };
    expect(naturalPocketKeys(scope, pokemonCards, species)).toHaveLength(2);
  });

  it('withExtras appends in added order and skips keys already present', () => {
    const natural: PocketKey[] = [{ kind: 'card', cardId: 'a', variant: null }];
    const result = withExtras(natural, [
      { cardId: 'c', variant: null },
      { cardId: 'a', variant: null },
      { cardId: 'd', variant: null },
      { cardId: 'c', variant: null },
    ]);
    expect(ids(result)).toEqual(['c:a:*', 'c:c:*', 'c:d:*']);
  });
});
