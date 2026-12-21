import journal from '../../../drizzle/meta/_journal.json';
import { PLACE_MARKS_OWNED_KEY, SHOW_VARIANT_BADGES_KEY } from '../settings';

export const BACKUP_FORMAT = 'pokebinder-backup';
// Oldest schema a backup may have; older files predate tables we restore into.
export const MIN_SCHEMA_VERSION = 6;
// Drizzle applies one journal entry per migration, so the count is the version.
export const CURRENT_SCHEMA_VERSION: number = journal.entries.length;
// Checked on disk before reading and again on the text before parsing.
export const MAX_BACKUP_BYTES = 20 * 1024 * 1024;
export const KEEP_BACKUPS = 5;
// Stored as 'true' / 'false'; the validator rejects anything else for these keys.
export const BOOLEAN_SETTING_KEYS = [PLACE_MARKS_OWNED_KEY, SHOW_VARIANT_BADGES_KEY] as const;
export const USER_SETTING_KEYS = ['displayCurrency', ...BOOLEAN_SETTING_KEYS] as const;

export type BackupReason = 'manual' | 'pre-restore' | 'pre-update';

/** A row exactly as raw `SELECT *` returns it (snake_case keys). */
export type RawRow = Record<string, string | number | null>;

export interface BackupSet {
  id: string;
  name: string;
  // Card ids let restore name the cards missing from the local catalogue.
  cardIds: string[];
}

export interface BackupData {
  binders: RawRow[];
  pages: RawRow[];
  slots: RawRow[];
  collection: RawRow[];
  manualVariants: { card_id: string; manual_variants: string[] }[];
  colourOverrides: { card_id: string; colour_override: string }[];
  settings: Record<string, string>;
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  schemaVersion: number;
  createdAt: string;
  reason: BackupReason;
  appVersion: string;
  summary: { binders: number; cards: number };
  sets: BackupSet[];
  data: BackupData;
}

/**
 * Version = number of journal entries applied (drizzle compares created_at to `when`).
 * Returns null when no migration has run (fresh install).
 */
export function schemaVersionFor(
  journalWhens: number[],
  lastAppliedCreatedAt: number | null,
): number | null {
  if (lastAppliedCreatedAt === null) return null;
  return journalWhens.filter((when) => when <= lastAppliedCreatedAt).length;
}
