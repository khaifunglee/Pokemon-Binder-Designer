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
});

describe('displayCost', () => {
  it('falls back to USD when the rate is missing', () => {
    expect(displayCost(10, 'EUR', null)).toBe(formatCurrency(10, 'USD'));
  });

  it('converts with a rate', () => {
    expect(displayCost(10, 'EUR', 0.5)).toBe(formatCurrency(5, 'EUR'));
  });
});
