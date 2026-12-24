/**
 * Runtime checks for REST set answers. The API is third-party and the types in ./types
 * are only our expectation: one `null` or half-filled set would otherwise throw halfway
 * through a listing and stop every set being stored. Pure: no React imports.
 */
import { isBoundedString, isId } from '../backup/fieldRules';
import type { DexSetBrief, DexSetDetail } from './types';

/** The backup validator refuses a longer set name, so a longer one must never be stored. */
export const MAX_SET_TEXT_LENGTH = 200;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isName = (value: unknown): boolean =>
  isBoundedString(value, MAX_SET_TEXT_LENGTH) && value.length > 0;

const isOptionalText = (value: unknown): boolean =>
  value == null || isBoundedString(value, MAX_SET_TEXT_LENGTH);

const isCount = (value: unknown): boolean => Number.isSafeInteger(value) && (value as number) >= 0;

export function isValidSetBrief(value: unknown): value is DexSetBrief {
  return isObject(value) && isId(value.id) && isName(value.name);
}

export function isValidSetDetail(value: unknown, requestedId: string): value is DexSetDetail {
  if (!isObject(value) || value.id !== requestedId || !isName(value.name)) return false;
  const { cardCount, serie, abbreviation } = value;
  if (!isObject(cardCount) || !isCount(cardCount.total) || !isCount(cardCount.official)) return false;
  // A missing series is left to isKnownNonPocketSet; a present one must be well formed.
  if (serie != null && !(isObject(serie) && isId(serie.id) && isOptionalText(serie.name))) {
    return false;
  }
  if (abbreviation != null && !(isObject(abbreviation) && isOptionalText(abbreviation.official))) {
    return false;
  }
  return [value.releaseDate, value.symbol, value.logo].every(isOptionalText);
}
