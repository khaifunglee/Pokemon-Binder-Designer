import {
  escapeLike,
  filterByTextAndNumber,
  foldText,
  likePattern,
  normalizeQuery,
  numberForms,
  setIdForms,
  numberMatches,
  MAX_SEARCH_WORDS,
  parseSearchQuery,
} from '../search';

describe('normalizeQuery', () => {
  it('trims and collapses whitespace', () => {
    expect(normalizeQuery('  pikachu  ')).toBe('pikachu');
    expect(normalizeQuery('mr.   mime')).toBe('mr. mime');
    expect(normalizeQuery('   ')).toBe('');
  });
});

describe('escapeLike', () => {
  it('escapes %, _ and backslash', () => {
    expect(escapeLike('100%')).toBe('100\\%');
    expect(escapeLike('a_b')).toBe('a\\_b');
    expect(escapeLike('a\\b')).toBe('a\\\\b');
  });
});

describe('likePattern', () => {
  it('wraps in wildcards', () => {
    expect(likePattern('pikachu')).toBe('%pikachu%');
  });

  it('returns null for blank input', () => {
    expect(likePattern('')).toBeNull();
    expect(likePattern('   ')).toBeNull();
  });

  it('escapes user wildcards', () => {
    expect(likePattern(' 50% _off ')).toBe('%50\\% \\_off%');
  });
});

describe('parseSearchQuery', () => {
  it('splits words from a number with a total', () => {
    expect(parseSearchQuery('seismitoad 105/086')).toEqual({
      words: ['seismitoad'],
      number: { prefix: '', digits: '105', total: 86 },
      numberAsWord: null,
    });
  });

  it('reads prefixed numbers without a total', () => {
    expect(parseSearchQuery('TG12').number).toEqual({ prefix: 'TG', digits: '12', total: null });
    expect(parseSearchQuery('swsh050').number).toEqual({ prefix: 'SWSH', digits: '50', total: null });
    expect(parseSearchQuery('GG01').number).toEqual({ prefix: 'GG', digits: '1', total: null });
  });

  it('keeps a code-like token as a possible word too, unless it has a total', () => {
    expect(parseSearchQuery('Pikachu SV3')).toMatchObject({ words: ['pikachu'], numberAsWord: 'sv3' });
    expect(parseSearchQuery('151').numberAsWord).toBe('151');
    expect(parseSearchQuery('105/086').numberAsWord).toBeNull();
  });

  it('keeps an all-zero number as 0', () => {
    expect(parseSearchQuery('000').number?.digits).toBe('0');
  });

  it('returns nothing for a blank query', () => {
    expect(parseSearchQuery('   ')).toEqual({ words: [], number: null, numberAsWord: null });
  });

  it('treats a long-prefixed token as a word', () => {
    expect(parseSearchQuery('Porygon2')).toEqual({ words: ['porygon2'], number: null, numberAsWord: null });
  });

  it('folds accents and case in words', () => {
    expect(parseSearchQuery('POKÉMON center').words).toEqual(['pokemon', 'center']);
    expect(foldText('Flabébé')).toBe('flabebe');
  });
});

describe('apostrophes', () => {
  const cards = [
    { name: 'Bill’s Analysis', number: '133' },
    { name: 'Pikachu', number: '025' },
  ];

  it.each(["bill's", 'bill’s', 'bill‘s'])('finds a curly-apostrophe name with %s', (query) => {
    expect(filterByTextAndNumber(cards, query, (card) => card)).toEqual([cards[0]]);
  });

  it('folds a curly-apostrophe word to a straight one', () => {
    expect(parseSearchQuery('Bill’s').words).toEqual(["bill's"]);
  });
});

describe('numberMatches', () => {
  it('ignores leading zeros', () => {
    expect(numberMatches('005', { prefix: '', digits: '5', total: null })).toBe(true);
    expect(numberMatches('15', { prefix: '', digits: '5', total: null })).toBe(false);
  });

  it('requires the prefix to match', () => {
    expect(numberMatches('TG12', { prefix: '', digits: '12', total: null })).toBe(false);
    expect(numberMatches('tg012', { prefix: 'TG', digits: '12', total: null })).toBe(true);
  });

  it('does not match a number with a suffix', () => {
    expect(numberMatches('25a', { prefix: '', digits: '25', total: null })).toBe(false);
  });
});

describe('numberForms', () => {
  it('lists padded stored forms', () => {
    expect(numberForms({ prefix: 'TG', digits: '12', total: null })).toEqual(
      expect.arrayContaining(['TG12', 'TG012']),
    );
    expect(numberForms({ prefix: '', digits: '5', total: null })).toEqual(
      expect.arrayContaining(['5', '05', '005']),
    );
  });
});

describe('filterByTextAndNumber', () => {
  const cards = [
    { name: 'Pikachu', number: '025' },
    { name: 'Raichu', number: '026' },
    { name: 'Pikachu ex', number: '57' },
  ];
  const read = (c: { name: string; number: string }) => c;

  it('returns everything for an empty query', () => {
    expect(filterByTextAndNumber(cards, '  ', read)).toEqual(cards);
  });

  it('filters by words and number together', () => {
    expect(filterByTextAndNumber(cards, 'pika', read)).toHaveLength(2);
    expect(filterByTextAndNumber(cards, 'pika 25', read)).toEqual([cards[0]]);
    expect(filterByTextAndNumber(cards, '26', read)).toEqual([cards[1]]);
  });
});

describe('parseSearchQuery word cap', () => {
  it('keeps at most MAX_SEARCH_WORDS words so one query cannot build a huge SQL condition', () => {
    const query = Array.from({ length: MAX_SEARCH_WORDS + 5 }, (_, index) => `word${index}x`).join(' ');
    const { words } = parseSearchQuery(query);
    expect(words).toHaveLength(MAX_SEARCH_WORDS);
    expect(words[0]).toBe('word0x');
  });
});

describe('parseSearchQuery number and words', () => {
  it('treats the first number-like token as the number and a later one as a word', () => {
    const parsed = parseSearchQuery('pikachu 25 165');
    expect(parsed.number).toEqual({ prefix: '', digits: '25', total: null });
    expect(parsed.words).toEqual(['pikachu', '165']);
  });
});

describe('setIdForms', () => {
  it('pads the digits after the prefix so sv3 reaches the zero-padded id sv03', () => {
    expect(setIdForms({ prefix: 'SV', digits: '3', total: null })).toEqual(['sv3', 'sv03', 'sv003', 'sv0003']);
  });

  it('gives the same forms for an already padded token', () => {
    expect(setIdForms({ prefix: 'SV', digits: '3', total: null })).toContain('sv03');
  });

  it('never turns swsh1 into swsh10', () => {
    const forms = setIdForms({ prefix: 'SWSH', digits: '1', total: null });
    expect(forms).toContain('swsh1');
    expect(forms).not.toContain('swsh10');
  });

  it('keeps two-digit numbers unpadded then pads', () => {
    expect(setIdForms({ prefix: 'SWSH', digits: '10', total: null })).toEqual(['swsh10', 'swsh010', 'swsh0010']);
  });
});
