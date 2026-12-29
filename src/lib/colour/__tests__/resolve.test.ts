import { ENERGY_COLOUR, resolveColourGroup, type ColourCardMeta, type StoredReading } from '../resolve';

function meta(overrides: Partial<ColourCardMeta> = {}): ColourCardMeta {
  return { name: 'Charmander', supertype: 'Pokémon', rarity: 'Ultra Rare', types: ['Fire'], hasImage: true, ...overrides };
}

const reading = (artGroup: Extract<StoredReading, { status: 'measured' }>['artGroup']): StoredReading => ({
  status: 'measured',
  artGroup,
  hue: 10,
  lightness: 0.4,
});

describe('ENERGY_COLOUR (spec 7.2)', () => {
  it.each([
    ['Grass', 'green'],
    ['Fire', 'red'],
    ['Water', 'blue'],
    ['Lightning', 'yellow'],
    ['Psychic', 'purple'],
    ['Fighting', 'brown'],
    ['Darkness', 'black'],
    ['Metal', 'grey'],
    ['Fairy', 'pink'],
    ['Dragon', 'gold'],
    ['Colorless', 'white'],
  ])('maps %s to %s', (energy, group) => {
    expect(ENERGY_COLOUR[energy]).toBe(group);
    expect(resolveColourGroup(meta({ rarity: 'Common', types: [energy] }), null, null)).toBe(group);
  });
});

describe('resolveColourGroup', () => {
  it('ignores stray spaces around the rarity', () => {
    // An unmeasured frame-rarity card: only a trimmed match avoids 'pending'.
    expect(resolveColourGroup(meta({ rarity: ' Common ', types: ['Water'] }), null, null)).toBe('blue');
    expect(resolveColourGroup(meta({ rarity: 'Hyper Rare ' }), null, null)).toBe('gold');
  });

  it('lets an override win over everything', () => {
    expect(resolveColourGroup(meta({ rarity: 'Common' }), reading('blue'), 'pink')).toBe('pink');
    expect(resolveColourGroup(meta({ hasImage: false }), null, 'gold')).toBe('gold');
  });

  it('puts a regular Trainer in the Trainer group', () => {
    expect(resolveColourGroup(meta({ supertype: 'Trainer', rarity: 'Common', types: [] }), null, null)).toBe('trainer');
  });

  it('reads a full-art Trainer from its artwork', () => {
    const card = meta({ supertype: 'Trainer', rarity: 'Ultra Rare', types: [] });
    expect(resolveColourGroup(card, reading('green'), null)).toBe('green');
  });

  it('matches full-art rarities case-insensitively', () => {
    const card = meta({ supertype: 'Trainer', rarity: 'ILLUSTRATION RARE', types: [] });
    expect(resolveColourGroup(card, reading('purple'), null)).toBe('purple');
  });

  it('puts Special Energy (no types) in Trainer', () => {
    expect(resolveColourGroup(meta({ supertype: 'Energy', rarity: 'Uncommon', types: [] }), null, null)).toBe('trainer');
  });

  it('maps a basic Energy to its type colour', () => {
    expect(resolveColourGroup(meta({ supertype: 'Energy', rarity: 'Common', types: ['Water'] }), null, null)).toBe('blue');
  });

  it('colours a frame card by energy type with no reading', () => {
    expect(resolveColourGroup(meta({ rarity: 'Common', types: ['Fighting'] }), null, null)).toBe('brown');
    expect(resolveColourGroup(meta({ rarity: 'Rare Holo', types: ['Fighting'] }), null, null)).toBe('brown');
  });

  it.each(['Pokémon', 'Trainer'])('files a Mega Hyper Rare %s under gold', (supertype) => {
    expect(resolveColourGroup(meta({ supertype, rarity: 'Mega Hyper Rare' }), null, null)).toBe('gold');
  });

  it('files Hyper rare under gold', () => {
    expect(resolveColourGroup(meta({ rarity: 'Hyper rare' }), null, null)).toBe('gold');
  });

  describe('art cards', () => {
    it('is no-image when the card has no image', () => {
      expect(resolveColourGroup(meta({ hasImage: false }), null, null)).toBe('no-image');
    });

    it('is no-image when the stored reading says so', () => {
      expect(resolveColourGroup(meta(), { status: 'no-image' }, null)).toBe('no-image');
    });

    it('is pending until measured', () => {
      expect(resolveColourGroup(meta(), null, null)).toBe('pending');
    });

    it('uses the art group when the reading found one', () => {
      expect(resolveColourGroup(meta(), reading('light'), null)).toBe('light');
    });

    it('falls back to the energy type when no colour dominates', () => {
      expect(resolveColourGroup(meta({ types: ['Darkness'] }), reading(null), null)).toBe('black');
    });

    it('falls back to white when there is no energy type', () => {
      expect(resolveColourGroup(meta({ types: [] }), reading(null), null)).toBe('white');
    });
  });
});

describe('typeless basic Energy cards', () => {
  const energy = (name: string, types: string[] = []) =>
    meta({ name, supertype: 'Energy', rarity: 'Common', types });

  it('takes the type from the name', () => {
    expect(resolveColourGroup(energy('Fire Energy'), null, null)).toBe('red');
    expect(resolveColourGroup(energy('Basic Water Energy'), null, null)).toBe('blue');
    expect(resolveColourGroup(energy('basic LIGHTNING energy'), null, null)).toBe('yellow');
  });

  it('keeps a typeless special Energy under trainer', () => {
    expect(resolveColourGroup(energy('Double Turbo Energy'), null, null)).toBe('trainer');
  });

  it('leaves a typed basic Energy on its stored type', () => {
    expect(resolveColourGroup(energy('Fire Energy', ['Water']), null, null)).toBe('blue');
  });
});
