import {
  convertUsd,
  displayCost,
  formatCurrency,
  isSupportedCurrency,
  parseRatesResponse,
  SUPPORTED_CURRENCIES,
} from '../currency';

describe('convertUsd', () => {
  it('multiplies by the rate', () => {
    expect(convertUsd(10, 0.92)).toBeCloseTo(9.2);
    expect(convertUsd(0, 1.5)).toBe(0);
  });
});

describe('formatCurrency', () => {
  it('formats known currencies', () => {
    expect(formatCurrency(12.345, 'USD')).toMatch(/12\.3[45]/);
    expect(formatCurrency(9.9, 'EUR')).toMatch(/9\.9/);
  });

  it.each(['JPY', 'KRW'])('shows no decimals for %s', (currency) => {
    const shown = formatCurrency(1234.56, currency);
    expect(shown).toMatch(/1,?235/);
    expect(shown).not.toContain('.');
  });

  it('keeps two decimals for other currencies', () => {
    expect(formatCurrency(5, 'USD')).toContain('5.00');
  });

  it('falls back for bogus currency codes', () => {
    expect(formatCurrency(5, 'NOPE')).toBe('NOPE 5.00');
  });
});

describe('SUPPORTED_CURRENCIES', () => {
  it('lists the picker currencies as three-letter uppercase codes', () => {
    expect(SUPPORTED_CURRENCIES).toContain('USD');
    expect(SUPPORTED_CURRENCIES.every((code) => /^[A-Z]{3}$/.test(code))).toBe(true);
  });

  it('isSupportedCurrency accepts only listed codes', () => {
    expect(isSupportedCurrency('EUR')).toBe(true);
    expect(isSupportedCurrency('eur')).toBe(false);
    expect(isSupportedCurrency('BRL')).toBe(false);
    expect(isSupportedCurrency(5)).toBe(false);
  });
});

describe('parseRatesResponse', () => {
  it('accepts a valid rates object', () => {
    expect(parseRatesResponse({ rates: { EUR: 0.9 } })).toEqual([
      { currency: 'EUR', ratePerUsd: 0.9 },
    ]);
  });

  it.each([
    ['negative rate', { rates: { EUR: -1 } }],
    ['zero rate', { rates: { EUR: 0 } }],
    ['NaN rate', { rates: { EUR: NaN } }],
    ['string rate', { rates: { EUR: '0.9' } }],
    ['lowercase key', { rates: { eur: 0.9 } }],
    ['missing rates', {}],
    ['array rates', { rates: [0.9] }],
    ['null body', null],
    ['non-object body', 'nope'],
  ])('rejects %s', (_label, body) => {
    expect(parseRatesResponse(body)).toBeNull();
  });

  it('returns null for an empty rates object', () => {
    // An empty response must not mark the rates cache fresh with nothing in it.
    expect(parseRatesResponse({ rates: {} })).toBeNull();
  });
});

describe('displayCost', () => {
  it('falls back to USD when the rate is missing', () => {
    expect(displayCost(10, 'EUR', null)).toBe(formatCurrency(10, 'USD'));
  });

  it('converts with a rate', () => {
    expect(displayCost(10, 'EUR', 0.5)).toBe(formatCurrency(5, 'EUR'));
  });
});

describe('parseRatesResponse edge cases', () => {
  it('ignores extra top-level fields such as amount, base and date', () => {
    expect(
      parseRatesResponse({ amount: 1, base: 'USD', date: '2026-12-15', rates: { EUR: 0.9, JPY: 150 } }),
    ).toEqual([
      { currency: 'EUR', ratePerUsd: 0.9 },
      { currency: 'JPY', ratePerUsd: 150 },
    ]);
  });

  it.each([
    ['an object rate', { rates: { EUR: { value: 0.9 } } }],
    ['a null rate', { rates: { EUR: null } }],
    ['an Infinity rate', { rates: { EUR: Infinity } }],
    ['a four-letter code', { rates: { EURO: 0.9 } }],
    ['a two-letter code', { rates: { EU: 0.9 } }],
    ['a code with a digit', { rates: { EU1: 0.9 } }],
    ['null rates', { rates: null }],
    ['string rates', { rates: 'EUR=0.9' }],
    ['one bad rate among good ones', { rates: { EUR: 0.9, GBP: 0.8, JPY: '150' } }],
  ])('rejects %s', (_label, body) => {
    expect(parseRatesResponse(body)).toBeNull();
  });

  it('rejects an array body', () => {
    expect(parseRatesResponse([{ rates: { EUR: 0.9 } }])).toBeNull();
  });
});

describe('displayCost edge cases', () => {
  it('formats zero in the display currency', () => {
    expect(displayCost(0, 'USD', 1)).toBe(formatCurrency(0, 'USD'));
    expect(displayCost(0, 'EUR', 0.9)).toBe(formatCurrency(0, 'EUR'));
  });

  it('converts with a non-USD rate above 1', () => {
    expect(displayCost(10, 'JPY', 150)).toBe(formatCurrency(1500, 'JPY'));
  });

  it('formats in USD, not the picked currency, when the rate is missing', () => {
    expect(displayCost(12.5, 'GBP', null)).toBe(formatCurrency(12.5, 'USD'));
    expect(displayCost(12.5, 'GBP', null)).not.toBe(formatCurrency(12.5, 'GBP'));
  });
});
