import { buildSpeciesIndex, cleanSpeciesName, type SpeciesCard } from '../species';

function card(overrides: Partial<SpeciesCard> & { id: string }): SpeciesCard {
  return {
    name: 'Pikachu',
    supertype: 'Pokémon',
    dexIds: [25],
    releaseDate: '2020-01-01',
    setId: 'swsh1',
    number: '1',
    ...overrides,
  };
}

describe('cleanSpeciesName', () => {
  it.each([
    ['Mega Golisopod ex', 'Golisopod'],
    ['Alolan Vulpix', 'Vulpix'],
    ["Team Rocket's Mewtwo ex", 'Mewtwo'],
    ['Charizard VSTAR', 'Charizard'],
    ['Mr. Mime', 'Mr. Mime'],
    ['Mega Charizard X ex', 'Charizard'],
    ['Dark Charizard', 'Charizard'],
    ['Pikachu V-UNION', 'Pikachu'],
    ['Mewtwo LV.X', 'Mewtwo'],
    ['Galarian  Zigzagoon', 'Zigzagoon'],
    ['Umbreon ☆', 'Umbreon'],
    ['Genesect-EX', 'Genesect'],
    ['Tapu Koko-GX', 'Tapu Koko'],
    ['M Charizard-EX', 'Charizard'],
    ['Primal Kyogre-EX', 'Kyogre'],
    ['Mime Jr.', 'Mime Jr.'],
    ['Porygon-Z', 'Porygon-Z'],
    ['Nidoran ♀', 'Nidoran ♀'],
    ['Ho-Oh', 'Ho-Oh'],
    ["Farfetch'd", "Farfetch'd"],
    ['Unown Z', 'Unown Z'],
  ])('%s -> %s', (input, expected) => {
    expect(cleanSpeciesName(input)).toBe(expected);
  });
});

describe('buildSpeciesIndex', () => {
  it('lists a card once when it repeats a dex number', () => {
    const index = buildSpeciesIndex([card({ id: 'pair', dexIds: [25, 25] })]);
    expect(index.cardIdsByDex.get(25)).toEqual(['pair']);
    expect(index.nameByDex.get(25)).toBe('Pikachu');
  });

  it('lists a multi-dex card under every dex number', () => {
    const index = buildSpeciesIndex([
      card({ id: 'tag', name: 'Pikachu & Eevee GX', dexIds: [25, 133] }),
    ]);
    expect(index.cardIdsByDex.get(25)).toEqual(['tag']);
    expect(index.cardIdsByDex.get(133)).toEqual(['tag']);
  });

  it('borrows the dex number of a same-named card when a card has none', () => {
    const index = buildSpeciesIndex([
      card({ id: 'a', name: 'Heracross', dexIds: [214], setId: 'sv1' }),
      card({ id: 'b', name: 'Heracross', dexIds: [], setId: 'me06', releaseDate: '2026-01-01' }),
    ]);
    expect(index.cardIdsByDex.get(214)).toEqual(['a', 'b']);
  });

  it('borrows through name cleaning (Mega Golisopod ex)', () => {
    const index = buildSpeciesIndex([
      card({ id: 'a', name: 'Golisopod', dexIds: [768] }),
      card({ id: 'b', name: 'Mega Golisopod ex', dexIds: [], releaseDate: '2026-01-01' }),
    ]);
    expect(index.cardIdsByDex.get(768)).toEqual(['a', 'b']);
  });

  it('leaves out a no-dex card when no name or several dex numbers match', () => {
    const none = buildSpeciesIndex([card({ id: 'x', name: 'Unknownmon', dexIds: [] })]);
    expect(none.cardIdsByDex.size).toBe(0);
    const ambiguous = buildSpeciesIndex([
      card({ id: 'a', name: 'Foo', dexIds: [1] }),
      card({ id: 'b', name: 'Foo', dexIds: [2] }),
      card({ id: 'c', name: 'Foo', dexIds: [] }),
    ]);
    expect(ambiguous.cardIdsByDex.get(1)).toEqual(['a']);
    expect(ambiguous.cardIdsByDex.get(2)).toEqual(['b']);
  });

  it('orders earliest print first: date, then set, then collector number, unknown date last', () => {
    const index = buildSpeciesIndex([
      card({ id: 'unknown', releaseDate: '' }),
      card({ id: 'late', releaseDate: '2022-01-01' }),
      card({ id: 'b10', releaseDate: '2010-01-01', setId: 'b', number: '10' }),
      card({ id: 'b2', releaseDate: '2010-01-01', setId: 'b', number: '2' }),
      card({ id: 'a1', releaseDate: '2010-01-01', setId: 'a', number: '1' }),
    ]);
    expect(index.cardIdsByDex.get(25)).toEqual(['a1', 'b2', 'b10', 'late', 'unknown']);
  });

  it('ignores non-Pokémon cards', () => {
    const index = buildSpeciesIndex([
      card({ id: 't', name: 'Pikachu Toy', supertype: 'Trainer', dexIds: [25] }),
    ]);
    expect(index.cardIdsByDex.size).toBe(0);
  });

  it('names a dex number by the most common cleaned name', () => {
    const index = buildSpeciesIndex([
      card({ id: '1', name: 'Pikachu' }),
      card({ id: '2', name: 'Pikachu ex' }),
      card({ id: '3', name: 'Detective Pikachu' }),
      card({ id: '4', name: 'Pikachu V' }),
    ]);
    expect(index.nameByDex.get(25)).toBe('Pikachu');
  });
});
