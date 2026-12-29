import {
  cardImageUris,
  deriveVariants,
  extractPrices,
  mapGraphqlCard,
  mapSetDetail,
} from '../mappers';
import type { DexCardDetail, DexSetDetail } from '../types';

// Trimmed real payloads (live API, 2026-07-19).
const setDetail: DexSetDetail = {
  id: 'me04',
  name: 'Chaos Rising',
  logo: 'https://assets.tcgdex.net/en/me/me04/logo',
  symbol: 'https://assets.tcgdex.net/univ/me/me04/symbol',
  cardCount: { total: 122, official: 86 },
  releaseDate: '2026-05-22',
  serie: { id: 'me', name: 'Mega Evolution' },
  abbreviation: { official: 'CRI' },
  cards: [
    {
      id: 'me04-003',
      localId: '003',
      name: 'Beedrill ex',
      image: 'https://assets.tcgdex.net/en/me/me04/003',
    },
  ],
};

const cardDetail: DexCardDetail = {
  id: 'me04-003',
  localId: '003',
  name: 'Beedrill ex',
  category: 'Pokemon',
  rarity: 'Double rare',
  types: ['Grass'],
  dexId: [15],
  image: 'https://assets.tcgdex.net/en/me/me04/003',
  set: { id: 'me04' },
  variants: { firstEdition: false, holo: true, normal: false, reverse: false },
  pricing: {
    tcgplayer: {
      unit: 'USD',
      updated: '2026-07-18T08:02:56.980Z',
      holofoil: { lowPrice: 0.1, midPrice: 0.97, marketPrice: 0.52 },
    },
  },
};

describe('mapSetDetail', () => {
  it('maps to our sets row with asset extensions and abbreviation', () => {
    expect(mapSetDetail(setDetail)).toEqual({
      id: 'me04',
      name: 'Chaos Rising',
      series: 'Mega Evolution',
      printedTotal: 86,
      total: 122,
      releaseDate: '2026-05-22',
      ptcgoCode: 'CRI',
      symbolUri: 'https://assets.tcgdex.net/univ/me/me04/symbol.webp',
      logoUri: 'https://assets.tcgdex.net/en/me/me04/logo.webp',
    });
  });

  it('tolerates missing optionals', () => {
    const row = mapSetDetail({
      id: 'x',
      name: 'X',
      cardCount: { total: 1, official: 1 },
      cards: [],
    });
    expect(row).toMatchObject({ series: '', releaseDate: '', ptcgoCode: null, logoUri: null });
  });

  it('drops symbol and logo URLs that are not on the TCGdex asset host', () => {
    const row = mapSetDetail({
      ...setDetail,
      logo: 'https://evil.example/logo',
      symbol: 'http://assets.tcgdex.net/univ/me/me04/symbol',
    });
    expect(row).toMatchObject({ logoUri: null, symbolUri: null });
  });
});

describe('deriveVariants', () => {
  it('reads the explicit flags', () => {
    expect(deriveVariants(cardDetail)).toEqual(['holofoil']);
    expect(deriveVariants({ variants: { normal: true, reverse: true } })).toEqual([
      'normal',
      'reverseHolofoil',
    ]);
    expect(
      deriveVariants({ variants: { normal: true, holo: true, firstEdition: true } }),
    ).toEqual(['normal', 'holofoil', '1stEditionHolofoil']);
  });

  it('never returns empty', () => {
    expect(deriveVariants({})).toEqual(['normal']);
    expect(deriveVariants({ variants: {} })).toEqual(['normal']);
  });
});

describe('mapGraphqlCard', () => {
  it('maps a Delta Reign card with no image or dex ids (me06-001, 2026-11-23)', () => {
    expect(
      mapGraphqlCard({
        id: 'me06-001',
        localId: '001',
        name: 'Heracross',
        rarity: 'Common',
        category: 'Pokemon',
        types: ['Grass'],
        dexId: null,
        illustrator: 'Satoshi Ito',
        image: null,
        set: { id: 'me06' },
        variants: { normal: true, reverse: false, holo: false, firstEdition: false },
      }),
    ).toEqual({
      id: 'me06-001',
      name: 'Heracross',
      setId: 'me06',
      number: '001',
      rarity: 'Common',
      supertype: 'Pokémon',
      types: ['Grass'],
      nationalPokedexNumbers: [],
      illustrator: 'Satoshi Ito',
      imageSmallUri: null,
      imageLargeUri: null,
      variants: ['normal'],
      flagVariants: ['normal'],
    });
  });

  const gqlCard = (image: string | null) => ({
    id: 'x-1',
    localId: '1',
    name: 'X',
    rarity: 'Common',
    category: 'Pokemon',
    types: ['Grass'],
    dexId: null,
    illustrator: null,
    image,
    set: { id: 'x' },
    variants: { normal: true, reverse: false, holo: false, firstEdition: false },
  });

  it('builds image URIs from an allowlisted base', () => {
    const mapped = mapGraphqlCard(gqlCard('https://assets.tcgdex.net/en/x/x/1'));
    expect(mapped.imageSmallUri).toBe('https://assets.tcgdex.net/en/x/x/1/low.webp');
    expect(mapped.imageLargeUri).toBe('https://assets.tcgdex.net/en/x/x/1/high.webp');
  });

  it('stores null image URIs for a base that is not on the allowlist', () => {
    for (const base of ['http://assets.tcgdex.net/a', 'https://evil.example/a', 'javascript:alert(1)']) {
      const mapped = mapGraphqlCard(gqlCard(base));
      expect(mapped.imageSmallUri).toBeNull();
      expect(mapped.imageLargeUri).toBeNull();
    }
  });
});

describe('extractPrices', () => {
  it('maps the legacy short "reverse" key', () => {
    expect(
      extractPrices({ pricing: { tcgplayer: { reverse: { marketPrice: 0.23 } } } }),
    ).toEqual([{ variant: 'reverseHolofoil', marketUsd: 0.23 }]);
  });

  it('maps hyphenated pricing keys with market→mid→low fallback', () => {
    expect(
      extractPrices({
        pricing: {
          tcgplayer: {
            unit: 'USD',
            'reverse-holofoil': { marketPrice: 0.25 },
            normal: { marketPrice: null, midPrice: 0.13 },
            holofoil: { marketPrice: null, midPrice: null, lowPrice: null },
          },
        },
      }),
    ).toEqual([
      { variant: 'normal', marketUsd: 0.13 },
      { variant: 'reverseHolofoil', marketUsd: 0.25 },
    ]);
  });

  it('ignores metadata keys and missing blocks', () => {
    expect(extractPrices(cardDetail)).toEqual([{ variant: 'holofoil', marketUsd: 0.52 }]);
    expect(extractPrices({})).toEqual([]);
  });
});

describe('extractPrices validation', () => {
  // Cast: the API can return junk at runtime that the static type forbids.
  const withEntry = (entry: unknown) =>
    extractPrices({ pricing: { tcgplayer: { normal: entry } } } as unknown as Pick<DexCardDetail, 'pricing'>);

  it('rejects string, boolean and absurdly large values', () => {
    expect(withEntry({ marketPrice: '12' })).toEqual([]);
    expect(withEntry({ marketPrice: true })).toEqual([]);
    expect(withEntry({ marketPrice: 1e308 })).toEqual([]);
  });

  it('falls through an invalid market price to a valid mid price', () => {
    expect(withEntry({ marketPrice: '12', midPrice: 3.5 })).toEqual([{ variant: 'normal', marketUsd: 3.5 }]);
  });
});

describe('cardImageUris', () => {
  it('appends quality suffixes', () => {
    expect(cardImageUris('https://a/b/003')).toEqual({
      small: 'https://a/b/003/low.webp',
      large: 'https://a/b/003/high.webp',
    });
    expect(cardImageUris(undefined)).toEqual({ small: null, large: null });
  });
});
