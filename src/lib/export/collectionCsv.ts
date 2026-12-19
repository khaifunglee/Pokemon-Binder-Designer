import { guardFormula, toCsv } from './csv';

/** One printed card + variant to write out. */
export interface ExportEntry {
  /** Only for error messages. */
  cardId?: string;
  setName: string;
  /** 0 when the set has no printed total. */
  printedTotal: number;
  cardName: string;
  number: string;
  rarity: string | null;
  variant: string;
  quantity: number;
}

/**
 * TCGplayer app columns, so the app's own importer (and other tools) detect the file.
 * Must stay the inverse of the import's variant and number reading.
 */
export const EXPORT_HEADER = [
  'Product Line',
  'Set Name',
  'Product Name',
  'Number',
  'Rarity',
  'Condition',
  'Printing',
  'Total Quantity',
] as const;

// The inverse of VARIANT_SYNONYMS in the import (src/lib/import/formats.ts); a test pins the round trip.
const PRINTINGS: Readonly<Record<string, string>> = {
  normal: 'Normal',
  holofoil: 'Holofoil',
  reverseHolofoil: 'Reverse Holofoil',
  '1stEditionNormal': '1st Edition',
  '1stEditionHolofoil': '1st Edition Holofoil',
  unlimited: 'Unlimited',
  unlimitedHolofoil: 'Unlimited Holofoil',
};

/** Throws on a variant with no printing name: the export fails rather than writing a row the import can't read back. */
export function printingForVariant(variant: string): string {
  // Own-key check so a variant named "constructor" can't hit Object.prototype.
  if (!Object.hasOwn(PRINTINGS, variant)) throw new Error(`no printing name for variant "${variant}"`);
  return PRINTINGS[variant];
}

/** A card's variant has no printing name, so its row can't be written. Callers detect it with instanceof. */
export class UnsupportedVariantError extends Error {
  constructor(cardId: string | undefined, variant: string) {
    super(`export: card ${cardId ?? 'unknown'} has unsupported variant "${variant}"`);
    this.name = 'UnsupportedVariantError';
  }
}

/** Same as printingForVariant, but the error names the card so the user and the log can find it. */
function printingForEntry(entry: ExportEntry): string {
  try {
    return printingForVariant(entry.variant);
  } catch {
    throw new UnsupportedVariantError(entry.cardId, entry.variant);
  }
}

/** "086/086" for plain numbers in a set with a printed total; otherwise the number as stored. */
export function formatCardNumber(number: string, printedTotal: number): string {
  if (!/^\d+$/.test(number) || printedTotal <= 0) return number;
  return `${number.padStart(3, '0')}/${String(printedTotal).padStart(3, '0')}`;
}

export function buildCollectionCsv(entries: readonly ExportEntry[]): string {
  return toCsv(
    EXPORT_HEADER,
    entries.map((entry) => [
      'Pokemon',
      guardFormula(entry.setName),
      guardFormula(entry.cardName),
      guardFormula(formatCardNumber(entry.number, entry.printedTotal)),
      guardFormula(entry.rarity ?? ''),
      'Near Mint',
      printingForEntry(entry),
      String(entry.quantity),
    ]),
  );
}

/** A safe file name stem from a binder name: lowercase letters, digits and dashes only. */
export function csvFileStem(name: string): string {
  const stem = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return stem === '' ? 'binder' : stem;
}
