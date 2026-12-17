/**
 * Card images are only ever fetched from the TCGdex asset host over https. The catalogue
 * comes from a third-party API, so a poisoned or odd URL must never reach fetch() (SSRF,
 * cleartext, or a local-scheme read). Pure: no React imports.
 */
const ALLOWED_IMAGE_HOST = 'assets.tcgdex.net';

export function isAllowedImageUrl(uri: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    return false;
  }
  // Exact host match: a suffix check would accept assets.tcgdex.net.evil.com.
  // Empty port = the https default (URL drops an explicit :443); any other port is refused.
  return (
    parsed.protocol === 'https:' &&
    parsed.hostname === ALLOWED_IMAGE_HOST &&
    parsed.port === '' &&
    parsed.username === '' &&
    parsed.password === ''
  );
}
