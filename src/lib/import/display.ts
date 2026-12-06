import { stripDeceptiveCharacters } from '../text';

const MAX_SHOWN_COUNT = 999;

/** A card count for the preview; a crafted file can hold counts like 1e308. */
export function displayCount(count: number): string {
  return count > MAX_SHOWN_COUNT ? `${MAX_SHOWN_COUNT}+` : String(count);
}

/** CSV text shown on screen, without control or bidi characters that could disguise it. */
export function displayCsvText(text: string): string {
  return stripDeceptiveCharacters(text);
}
