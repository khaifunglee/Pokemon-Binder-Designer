import { hasDeceptiveCharacters } from '../text';

// Shared by the backup validator and the template scope parser, so neither has to import the other.
export const MAX_ID_LENGTH = 200;

export function isBoundedString(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.length <= maxLength;
}

/** Text shown as the user's own words: no controls or bidi tricks from a crafted file. */
export function isShownText(value: unknown, maxLength: number): value is string {
  return isBoundedString(value, maxLength) && !hasDeceptiveCharacters(value);
}

export function isId(value: unknown): value is string {
  return isBoundedString(value, MAX_ID_LENGTH) && value.length > 0;
}
