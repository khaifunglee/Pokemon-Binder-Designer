import { stripInvisible, stripSpoofingCharacters, truncateText } from '../text';
import type { ImportFormat, ParsedImport, SkipKind } from './types';

const MAX_SHOWN_COUNT = 999;

/** A card count for the preview; a crafted file can hold counts like 1e308. */
export function displayCount(count: number): string {
  return count > MAX_SHOWN_COUNT ? `${MAX_SHOWN_COUNT}+` : String(count);
}

/**
 * "1 row", "2 rows". `shownCount` replaces the number when it needs capping
 * (displayCount), while `count` still picks the word.
 */
export function countText(
  count: number,
  singular: string,
  plural: string,
  shownCount: string = String(count),
): string {
  return `${shownCount} ${count === 1 ? singular : plural}`;
}

/** Longest CSV-derived text shown in one line of the preview, before the "…". */
export const MAX_SHOWN_CSV_TEXT_LENGTH = 200;

/**
 * CSV text shown on screen, without control, separator, bidi or zero-width
 * characters that could disguise it, and cut short so one huge cell can't make a huge
 * Text node.
 */
export function displayCsvText(text: string): string {
  const clean = stripInvisible(stripSpoofingCharacters(text));
  return clean.length > MAX_SHOWN_CSV_TEXT_LENGTH
    ? `${truncateText(clean, MAX_SHOWN_CSV_TEXT_LENGTH)}…`
    : clean;
}

const FORMAT_LABELS: Record<ImportFormat, string> = {
  tcgplayer: 'TCGplayer',
  pkmnbindr: 'pkmnbindr',
  collectr: 'Collectr (unverified)',
  generic: 'Other CSV',
};

export function formatLabel(format: ImportFormat): string {
  return FORMAT_LABELS[format];
}

// Display order of the skip reasons; zero-quantity reads "with 0 copies"; bad-quantity and no-identity both read "unreadable".
const SKIP_GROUPS: { label: string; kinds: SkipKind[] }[] = [
  { label: 'Japanese', kinds: ['japanese'] },
  { label: 'sealed', kinds: ['sealed'] },
  { label: 'not Pokémon', kinds: ['not-pokemon'] },
  { label: 'with 0 copies', kinds: ['zero-quantity'] },
  { label: 'unreadable', kinds: ['bad-quantity', 'no-identity'] },
];

/** "3 skipped: 2 Japanese, 1 sealed", or null when nothing was skipped. */
export function skipBreakdownText(skipped: ParsedImport['skipped']): string | null {
  if (skipped.length === 0) return null;
  const parts = SKIP_GROUPS.map(({ label, kinds }) => ({
    label,
    count: skipped.filter((s) => kinds.includes(s.kind)).length,
  }))
    .filter((group) => group.count > 0)
    .map((group) => `${displayCount(group.count)} ${group.label}`);
  return `${displayCount(skipped.length)} skipped: ${parts.join(', ')}`;
}

export function placedPagesText(firstPage: number | null, lastPage: number | null): string | null {
  if (firstPage === null || lastPage === null) return null;
  return firstPage === lastPage
    ? `Placed on page ${firstPage}.`
    : `Placed on pages ${firstPage}–${lastPage}.`;
}
