import { isAllowedImageUrl } from '../imageUrl';

describe('isAllowedImageUrl', () => {
  it('allows https on assets.tcgdex.net', () => {
    expect(isAllowedImageUrl('https://assets.tcgdex.net/en/base/base1/4/low.webp')).toBe(true);
  });

  it.each([
    ['http', 'http://assets.tcgdex.net/a.webp'],
    ['another host', 'https://example.com/a.webp'],
    ['javascript scheme', 'javascript:alert(1)'],
    ['lookalike suffix host', 'https://assets.tcgdex.net.evil.com/a.webp'],
    ['userinfo trick', 'https://assets.tcgdex.net@evil.com/a.webp'],
    ['malformed', 'not a url'],
    ['empty', ''],
  ])('refuses %s', (_label, uri) => {
    expect(isAllowedImageUrl(uri)).toBe(false);
  });
});
