import { parseCsv } from './csv';
import { stripFormulaGuard } from '../export/csv';
import { MAX_IMPORT_CELL_LENGTH, MAX_IMPORT_ROWS } from './limits';
import { UserFacingError } from '../userFacingError';
import type { ImportFormat, ImportRow, ParsedImport, SkipKind } from './types';

/**
 * Header-driven CSV import. pkmnbindr and TCGplayer are detected by
 * signature and locked against the user's real exports (2026-12-08);
 * Collectr is best-effort, reconstructed from a third-party guide and not
 * verified against a real export. Anything unrecognized falls back to
 * 'generic', which maps headers by synonym, so a format mismatch degrades
 * gracefully instead of failing.
 */

/** Column synonyms → normalized keys, lowercase-trimmed for lookup. */
const HEADER_SYNONYMS: Record<string, keyof RawRow> = {
  // name
  'simple name': 'name',
  'product name': 'name',
  'card name': 'name',
  name: 'name',
  card: 'name',
  // set code
  'set code': 'setCode',
  'set id': 'setCode',
  code: 'setCode',
  // set name
  set: 'setName',
  'set name': 'setName',
  edition: 'setName',
  // number
  'card number': 'number',
  number: 'number',
  'collector number': 'number',
  no: 'number',
  '#': 'number',
  // quantity
  quantity: 'quantity',
  qty: 'quantity',
  count: 'quantity',
  // TCGplayer app: Total Quantity is the owned count, Add to Quantity the pending add
  'total quantity': 'totalQuantity',
  'add to quantity': 'addQuantity',
  // variant
  printing: 'variant',
  variant: 'variant',
  variance: 'variant',
  foil: 'variant',
  // condition
  condition: 'condition',
  'card condition': 'condition',
  // product line: only used by the skip rules (other games, Japanese).
  // Collectr's "Category" also means the game, but only for format 'collectr' (see headerField).
  'product line': 'productLine',
  game: 'productLine',
  // rarity: only used by the sealed-product rule
  rarity: 'rarity',
  // pkmnbindr binder export (headers are lowercased before lookup)
  'card.name': 'name',
  'card.set.id': 'setCode',
  'card.set.name': 'setName',
  'card.number': 'number',
  'card.rarity': 'rarity',
  'card.reverseholo': 'reverseHolo',
  position: 'position',
};

interface RawRow {
  name?: string;
  setCode?: string;
  setName?: string;
  number?: string;
  quantity?: string;
  totalQuantity?: string;
  addQuantity?: string;
  variant?: string;
  condition?: string;
  productLine?: string;
  rarity?: string;
  reverseHolo?: string;
  position?: string;
}

const VARIANT_SYNONYMS: Record<string, string> = {
  normal: 'normal',
  'non holo': 'normal',
  'non-holo': 'normal',
  holo: 'holofoil',
  holofoil: 'holofoil',
  foil: 'holofoil',
  'reverse holo': 'reverseHolofoil',
  'reverse holofoil': 'reverseHolofoil',
  'reverse-holo': 'reverseHolofoil',
  reverse: 'reverseHolofoil',
  '1st edition': '1stEditionNormal',
  '1st edition normal': '1stEditionNormal',
  'first edition': '1stEditionNormal',
  '1st edition holofoil': '1stEditionHolofoil',
  '1st edition holo': '1stEditionHolofoil',
  'first edition holofoil': '1stEditionHolofoil',
  unlimited: 'unlimited',
  'unlimited holofoil': 'unlimitedHolofoil',
};

export function normalizeVariant(raw: string | undefined): string | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase();
  // Own-key check: a file cell like "constructor" must not hit Object.prototype.
  return Object.hasOwn(VARIANT_SYNONYMS, key) ? VARIANT_SYNONYMS[key] : null;
}

/** "025/198" → "025"; trims whitespace, keeps alpha numbers ("TG12"). */
export function normalizeNumber(raw: string | undefined): string | null {
  if (!raw) return null;
  const beforeSlash = raw.split('/')[0].trim();
  return beforeSlash === '' ? null : beforeSlash;
}

/**
 * The field a header maps to. Collectr's "Category" holds the game; in other
 * CSVs a Category column is usually the card category (Trainer, Energy), which
 * must not make the skip rules drop the row as "not a Pokémon card".
 */
function headerField(key: string, format: ImportFormat): keyof RawRow | undefined {
  if (key === 'category') return format === 'collectr' ? 'productLine' : undefined;
  // Own-key check: a header named "constructor" must not hit Object.prototype.
  return Object.hasOwn(HEADER_SYNONYMS, key) ? HEADER_SYNONYMS[key] : undefined;
}

/** Header signatures, checked in order; see the step 4b design, section 1. */
export function detectFormat(headerKeys: string[]): ImportFormat {
  const has = (k: string) => headerKeys.includes(k);
  // pkmnbindr binder export: position,card.id,card.name,…
  if (has('position') && has('card.id')) return 'pkmnbindr';
  // TCGplayer app export: Product Line,Set Name,Product Name,…,Printing
  if (has('product line') && has('set name') && has('product name') && has('printing')) {
    return 'tcgplayer';
  }
  // Older TCGplayer layout (unverified): Simple Name,Set Code,Printing
  if (has('simple name') && has('set code') && has('printing')) return 'tcgplayer';
  // Collectr (unverified, column names from CardCurrent's guide)
  if (has('product name') && (has('variance') || has('card condition'))) return 'collectr';
  return 'generic';
}

export interface SkipFields {
  productLine: string | null;
  condition: string | null;
  number: string | null;
  rarity: string | null;
  setCode: string | null;
  format: ImportFormat;
}

/** Why a row is not an English Pokémon single, or null when it is one. */
export function skipKindFor(fields: SkipFields): SkipKind | null {
  const line = fields.productLine?.trim().toLowerCase() ?? null;
  const condition = fields.condition?.trim().toLowerCase() ?? null;
  const setCode = fields.setCode?.trim().toLowerCase() ?? null;

  // Japanese is checked before not-Pokémon: "Pokemon Japan" is not a Pokémon match.
  if (
    (line !== null && line.includes('japan')) ||
    (condition !== null && condition.endsWith('- japanese')) ||
    (fields.format === 'pkmnbindr' && setCode !== null && setCode.endsWith('_ja'))
  ) {
    return 'japanese';
  }
  if (condition === 'unopened') return 'sealed';
  if (fields.format === 'tcgplayer' && fields.number === null && fields.rarity === null) {
    return 'sealed';
  }
  if (line !== null && line !== '') {
    const folded = line.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (!/^pokemon( tcg)?$/.test(folded)) return 'not-pokemon';
  }
  return null;
}

const SKIP_REASONS: Record<SkipKind, string> = {
  'bad-quantity': 'bad quantity',
  'zero-quantity': '0 copies',
  'no-identity': 'no card name or number',
  japanese: 'Japanese card',
  sealed: 'sealed product',
  'not-pokemon': 'not a Pokémon card',
};

export function parseImportCsv(text: string): ParsedImport {
  // The header plus the data rows allowed.
  const table = parseCsv(text, MAX_IMPORT_ROWS + 1);
  if (table.length === 0) return { format: 'generic', rows: [], skipped: [] };
  // Blank lines are already gone, so every row after the header is data.
  if (table.length - 1 > MAX_IMPORT_ROWS) {
    throw new UserFacingError('This file has more than 20,000 rows. Split it and import the parts.');
  }

  // Excel's "CSV UTF-8" prepends a BOM that would hide the first header.
  const headerKeys = table[0].map((h) => h.replace(/^\uFEFF/, '').trim().toLowerCase());
  const format = detectFormat(headerKeys);

  // Column index → normalized field, one column per field. More-specific
  // (longer) header names claim their field first, so TCGplayer's
  // "Simple Name" wins the name field over its "Name" column.
  const mapping = new Map<number, keyof RawRow>();
  const claimed = new Set<keyof RawRow>();
  const entries = [...headerKeys.entries()].sort(([, a], [, b]) => b.length - a.length);
  for (const [idx, key] of entries) {
    const field = headerField(key, format);
    if (field && !claimed.has(field)) {
      mapping.set(idx, field);
      claimed.add(field);
    }
  }

  const rows: ImportRow[] = [];
  // Parallel to rows: numeric pkmnbindr position, or null when absent/non-numeric.
  const positions: (number | null)[] = [];
  const skipped: ParsedImport['skipped'] = [];

  for (let r = 1; r < table.length; r++) {
    const line = r + 1;
    const raw: RawRow = {};
    let cellTooLong = false;
    for (const [idx, field] of mapping) {
      const cell = table[r][idx];
      if (cell !== undefined && cell.length > MAX_IMPORT_CELL_LENGTH) cellTooLong = true;
      const value = cell?.trim();
      if (value) raw[field] = value;
    }
    // No real card field is this long; a crafted one would only slow matching and the preview.
    if (cellTooLong) {
      skipped.push({ line, kind: 'no-identity', reason: 'cell too long' });
      continue;
    }

    // TCGplayer app: Total Quantity when it holds a number, else Add to Quantity.
    const total = raw.totalQuantity !== undefined ? Number(raw.totalQuantity) : NaN;
    const quantityText = Number.isFinite(total)
      ? raw.totalQuantity
      : (raw.addQuantity ?? raw.quantity);
    const quantity = quantityText === undefined ? 1 : Number(quantityText);
    // A quantity of exactly 0 is a sold or removed card, not a broken cell.
    if (quantity === 0) {
      skipped.push({ line, kind: 'zero-quantity', reason: SKIP_REASONS['zero-quantity'] });
      continue;
    }
    if (!Number.isFinite(quantity) || quantity < 1) {
      skipped.push({ line, kind: 'bad-quantity', reason: `bad quantity "${quantityText}"` });
      continue;
    }
    const number = normalizeNumber(raw.number === undefined ? raw.number : stripFormulaGuard(raw.number));
    const name = raw.name === undefined ? null : stripFormulaGuard(raw.name);
    const skipKind = skipKindFor({
      productLine: raw.productLine ?? null,
      condition: raw.condition ?? null,
      number,
      rarity: raw.rarity === undefined ? null : stripFormulaGuard(raw.rarity),
      setCode: raw.setCode ?? null,
      format,
    });
    if (skipKind !== null) {
      skipped.push({ line, kind: skipKind, reason: SKIP_REASONS[skipKind] });
      continue;
    }
    if (!name && !number) {
      skipped.push({ line, kind: 'no-identity', reason: 'no card name or number' });
      continue;
    }

    // pkmnbindr has no variant column, only a reverse-holo flag; it is read only for format 'pkmnbindr'.
    const isReverseHolo = format === 'pkmnbindr' && raw.reverseHolo?.toLowerCase() === 'true';
    const variantRaw = isReverseHolo ? 'Reverse Holo' : (raw.variant ?? null);
    positions.push(
      raw.position !== undefined && /^\d{1,9}$/.test(raw.position) ? Number(raw.position) : null,
    );

    rows.push({
      line,
      name,
      setCode: raw.setCode ?? null,
      setName: raw.setName === undefined ? null : stripFormulaGuard(raw.setName),
      number,
      quantity: Math.floor(quantity),
      variantHint: isReverseHolo ? 'reverseHolofoil' : normalizeVariant(raw.variant),
      variantRaw,
      condition: raw.condition ?? null,
    });
  }

  if (format === 'pkmnbindr') {
    // Stable sort (guaranteed in modern JS): equal positions and bad
    // positions keep file order; bad positions go after all numeric ones.
    const order = rows.map((_, i) => i);
    order.sort((a, b) => {
      const pa = positions[a];
      const pb = positions[b];
      if (pa === null && pb === null) return 0;
      if (pa === null) return 1;
      if (pb === null) return -1;
      return pa - pb;
    });
    return { format, rows: order.map((i) => rows[i]), skipped };
  }

  return { format, rows, skipped };
}
