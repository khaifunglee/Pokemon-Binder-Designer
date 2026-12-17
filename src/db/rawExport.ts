import { referencedCardIds, type RawExport } from '../lib/backup/build';
import type { RawRow } from '../lib/backup/format';
import { chunk } from './variantSources';

/**
 * The slice of expo-sqlite's database the export needs. Kept this narrow so a test can run
 * the real export against an in-memory database.
 */
export interface RawReader {
  getAllSync<T>(sql: string, params: string[]): T[];
}

function placeholders(count: number): string {
  // Only '?' markers are built here; every value is bound, never concatenated.
  return Array.from({ length: count }, () => '?').join(', ');
}

function parseStringArray(text: unknown): string[] {
  if (typeof text !== 'string') return [];
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === 'string')
      : [];
  } catch {
    return [];
  }
}

/**
 * Raw SQL on purpose, not Drizzle's typed tables: the pre-update backup runs
 * while the database may still be one or more migrations behind this code,
 * so the export must copy whatever columns exist and let the backup upgrade
 * chain reshape them on restore.
 */
export function readRawExport(sqlite: RawReader): RawExport {
  const bindersRows = sqlite.getAllSync<RawRow>('SELECT * FROM binders', []);
  const pagesRows = sqlite.getAllSync<RawRow>('SELECT * FROM pages', []);
  const slotsRows = sqlite.getAllSync<RawRow>('SELECT * FROM slots', []);
  const collectionRows = sqlite.getAllSync<RawRow>('SELECT * FROM collection', []);
  const settingsRows = sqlite.getAllSync<RawRow>('SELECT key, value FROM app_settings', []);
  // manual_variants exists from schema version 6, the oldest a backup supports.
  const manualRows = sqlite.getAllSync<{ id: string; manual_variants: string }>(
    "SELECT id, manual_variants FROM cards WHERE manual_variants != '[]'",
    [],
  );
  const manualVariants = manualRows
    .map((row) => ({ card_id: row.id, manual_variants: parseStringArray(row.manual_variants) }))
    .filter((row) => row.manual_variants.length > 0);

  // colour_override arrived in migration 0009; the pre-update backup may run before it applies.
  const cardColumns = sqlite.getAllSync<{ name: string }>('PRAGMA table_info(cards)', []);
  const colourOverrides = cardColumns.some((column) => column.name === 'colour_override')
    ? sqlite.getAllSync<{ card_id: string; colour_override: string }>(
        'SELECT id AS card_id, colour_override FROM cards WHERE colour_override IS NOT NULL',
        [],
      )
    : [];

  const referenced = referencedCardIds(slotsRows, collectionRows, manualVariants, colourOverrides);

  const cardSets: RawExport['cardSets'] = [];
  for (const ids of chunk([...referenced])) {
    cardSets.push(
      ...sqlite.getAllSync<RawExport['cardSets'][number]>(
        `SELECT c.id AS card_id, c.set_id AS set_id, s.name AS set_name
         FROM cards c JOIN sets s ON s.id = c.set_id
         WHERE c.id IN (${placeholders(ids.length)})`,
        ids,
      ),
    );
  }

  return {
    binders: bindersRows,
    pages: pagesRows,
    slots: slotsRows,
    collection: collectionRows,
    manualVariants,
    colourOverrides,
    settings: settingsRows,
    cardSets,
  };
}
