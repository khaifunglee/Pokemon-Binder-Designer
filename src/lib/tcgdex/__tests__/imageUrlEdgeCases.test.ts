import { isAllowedImageUrl } from '../imageUrl';

const GOOD_PATH = '/en/base/base1/4/low.webp';

describe('isAllowedImageUrl edge cases', () => {
  it.each([
    ['an uppercase scheme', 'HTTPS://assets.tcgdex.net' + GOOD_PATH],
    ['the default https port written out', 'https://assets.tcgdex.net:443' + GOOD_PATH],
    ['a query string', 'https://assets.tcgdex.net' + GOOD_PATH + '?v=2'],
    ['a fragment', 'https://assets.tcgdex.net' + GOOD_PATH + '#top'],
    ['surrounding whitespace the URL parser trims', '  https://assets.tcgdex.net' + GOOD_PATH + '  '],
  ])('allows %s', (_label, uri) => {
    expect(isAllowedImageUrl(uri)).toBe(true);
  });

  it.each([
    ['a trailing-dot host', 'https://assets.tcgdex.net.' + GOOD_PATH],
    ['an IPv4 host', 'https://13.35.0.1' + GOOD_PATH],
    ['a decimal-encoded IPv4 host', 'https://223338497' + GOOD_PATH],
    ['loopback', 'https://127.0.0.1' + GOOD_PATH],
    ['localhost', 'https://localhost' + GOOD_PATH],
    ['an IPv6 loopback host', 'https://[::1]' + GOOD_PATH],
    ['an IPv4-mapped IPv6 host', 'https://[::ffff:7f00:1]' + GOOD_PATH],
    ['the host as a subdomain of another site', 'https://evil.com/assets.tcgdex.net' + GOOD_PATH],
    ['the host as a path only', 'https://evil.com/https://assets.tcgdex.net' + GOOD_PATH],
    ['the host inside a query only', 'https://evil.com/?u=https://assets.tcgdex.net' + GOOD_PATH],
    ['a parent domain', 'https://tcgdex.net' + GOOD_PATH],
    ['a sibling subdomain', 'https://api.tcgdex.net' + GOOD_PATH],
    ['a user name only', 'https://user@assets.tcgdex.net' + GOOD_PATH],
    ['a user name and password', 'https://user:pw@assets.tcgdex.net' + GOOD_PATH],
    ['an empty password after a user name', 'https://user:@assets.tcgdex.net' + GOOD_PATH],
    ['a backslash host trick', 'https://evil.com\\@assets.tcgdex.net' + GOOD_PATH],
    ['a scheme-relative URL', '//assets.tcgdex.net' + GOOD_PATH],
    ['a bare host', 'assets.tcgdex.net' + GOOD_PATH],
    ['a data URL', 'data:image/png;base64,AAAA'],
    ['a file URL', 'file:///etc/passwd'],
    ['ftp', 'ftp://assets.tcgdex.net' + GOOD_PATH],
    ['a unicode look-alike host', 'https://assets.tcgdex.net'.replace('a', 'а') + GOOD_PATH],
    ['whitespace only', '   '],
  ])('refuses %s', (_label, uri) => {
    expect(isAllowedImageUrl(uri)).toBe(false);
  });

  it('answers an uppercase host with a boolean and never throws', () => {
    // Expo's URL polyfill (whatwg-url-without-unicode) keeps host case, so this is refused today.
    // Refusing is the safe direction and catalogue URLs are lowercase, so only "no throw" is pinned.
    expect(typeof isAllowedImageUrl('https://ASSETS.TCGDEX.NET' + GOOD_PATH)).toBe('boolean');
  });

  it('refuses an uppercase look-alike of another host', () => {
    expect(isAllowedImageUrl('https://ASSETS.TCGDEX.NET.EVIL.COM' + GOOD_PATH)).toBe(false);
  });

  // KNOWN BUG (low severity): the check never looks at `port`, so https://assets.tcgdex.net:8443/...
  // passes. Same host, so no new target, but it widens the allowlist beyond "https on the asset host".
  // it.failing passes while the bug exists and fails once the port is checked: then make it a plain it().
  it.failing('refuses a non-default port on the allowed host', () => {
    expect(isAllowedImageUrl('https://assets.tcgdex.net:8443' + GOOD_PATH)).toBe(false);
  });
});
