import { isValidSetBrief, isValidSetDetail } from '../setGuard';

const good = {
  id: 'me04',
  name: 'Chaos Rising',
  cardCount: { total: 122, official: 86 },
  serie: { id: 'me', name: 'Mega Evolution' },
};

describe('isValidSetDetail', () => {
  it('accepts a set with and without its optional text', () => {
    expect(isValidSetDetail(good, 'me04')).toBe(true);
    expect(isValidSetDetail({ ...good, releaseDate: null, abbreviation: {}, logo: null }, 'me04')).toBe(true);
  });

  it.each<[string, unknown]>([
    ['null', null],
    ['an array', [good]],
    ['another id', { ...good, id: 'me05' }],
    ['an empty name', { ...good, name: '' }],
    ['a name over 200 characters', { ...good, name: 'x'.repeat(201) }],
    ['no cardCount', { ...good, cardCount: undefined }],
    ['a negative count', { ...good, cardCount: { total: -1, official: 1 } }],
    ['a fractional count', { ...good, cardCount: { total: 1, official: 0.5 } }],
    ['a series without an id', { ...good, serie: { name: 'X' } }],
    ['a numeric logo', { ...good, logo: 7 }],
    ['an oversized set code', { ...good, abbreviation: { official: 'x'.repeat(201) } }],
  ])('rejects %s', (_case, value) => {
    expect(isValidSetDetail(value, 'me04')).toBe(false);
  });
});

describe('isValidSetBrief', () => {
  it('needs an id and a name', () => {
    expect(isValidSetBrief({ id: 'a', name: 'A' })).toBe(true);
    expect(isValidSetBrief({ id: 'a' })).toBe(false);
    expect(isValidSetBrief(null)).toBe(false);
  });
});
