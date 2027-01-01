import { inArray } from 'drizzle-orm';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

import appConfig from '../../app.json';
import journal from '../../drizzle/meta/_journal.json';
import { buildBackup } from '../lib/backup/build';
import { backupFileName, parseBackupFileName, selectForDeletion } from '../lib/backup/files';
import {
  KEEP_BACKUPS,
  MAX_BACKUP_BYTES,
  schemaVersionFor,
  type BackupReason,
} from '../lib/backup/format';
import { partitionForCatalogue, restoredCardIds, type MissingCards } from '../lib/backup/missing';
import { NOT_A_BACKUP, parseBackup, type RestoreData } from '../lib/backup/validate';
import { errorSummary } from '../lib/errorSummary';
import { UserFacingError } from '../lib/userFacingError';
import { useUiStore } from '../state/uiStore';
import { db, sqlite } from './client';
import { readRawExport } from './rawExport';
import { applyRestoreWrites } from './restoreWrites';
import { cards, sets } from './schema';
import { chunk } from './variantSources';

const BACKUP_DIR = `${FileSystem.documentDirectory}backups/`;
// Same wording as parseBackup's size check, so both paths show one message.
const TOO_LARGE = 'This file is too large to be a Grail Pages backup.';
const JOURNAL_WHENS = journal.entries.map((entry) => entry.when);

/** Null when no Drizzle migration has run yet (fresh install). */
export function readAppliedSchemaVersion(): number | null {
  const table = sqlite.getFirstSync<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'",
  );
  if (!table) return null;
  const last = sqlite.getFirstSync<{ created_at: number | string | null }>(
    'SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 1',
  );
  // An empty migrations table means no migration has applied yet.
  if (!last || last.created_at == null) return null;
  return schemaVersionFor(JOURNAL_WHENS, Number(last.created_at));
}

/** Any binder or collection row: the rule for whether an automatic backup is worth keeping. */
export function hasUserData(): boolean {
  const binder = sqlite.getFirstSync('SELECT 1 AS found FROM binders LIMIT 1');
  if (binder) return true;
  const owned = sqlite.getFirstSync('SELECT 1 AS found FROM collection LIMIT 1');
  return owned != null;
}

/** Writes a backup of the current user data; returns its file name. Does not prune. */
export async function createBackup(reason: BackupReason): Promise<string> {
  const schemaVersion = readAppliedSchemaVersion();
  if (schemaVersion === null) throw new Error('No database schema to back up yet');
  const now = new Date();
  const backup = buildBackup(readRawExport(sqlite), {
    schemaVersion,
    reason,
    now,
    appVersion: appConfig.expo.version,
  });
  const text = JSON.stringify(backup);
  // A backup that can't be restored is worse than none: it looks like a safety
  // net. Self-check with the same validator restore uses, and write nothing on failure.
  const check = parseBackup(text);
  if (!check.ok) throw new UserFacingError("Couldn't create a backup that can be restored: " + check.reason);
  const fileName = backupFileName(now, reason);
  await FileSystem.makeDirectoryAsync(BACKUP_DIR, { intermediates: true });
  await FileSystem.writeAsStringAsync(BACKUP_DIR + fileName, text);
  return fileName;
}

/** Only names our own naming scheme produces, so a caller can't reach outside the dir. */
export function backupUri(fileName: string): string {
  if (!parseBackupFileName(fileName)) throw new Error('Not a backup file name');
  return BACKUP_DIR + fileName;
}

export interface BackupListItem {
  fileName: string;
  createdAt: Date;
  reason: BackupReason;
  /** null = the file could not be read or is not a backup. */
  summary: { binders: number; cards: number } | null;
}

async function readBackupNames(): Promise<string[]> {
  const info = await FileSystem.getInfoAsync(BACKUP_DIR);
  if (!info.exists) return [];
  const names = await FileSystem.readDirectoryAsync(BACKUP_DIR);
  return names.filter((name) => parseBackupFileName(name) !== null);
}

function readSummary(file: unknown): BackupListItem['summary'] {
  if (typeof file !== 'object' || file === null) return null;
  const summary = (file as { summary?: unknown }).summary;
  if (typeof summary !== 'object' || summary === null) return null;
  const { binders: binderCount, cards: cardCount } = summary as Record<string, unknown>;
  if (!Number.isSafeInteger(binderCount) || !Number.isSafeInteger(cardCount)) return null;
  return { binders: binderCount as number, cards: cardCount as number };
}

/** Newest first. One unreadable file shows with a null summary instead of failing the list. */
export async function listBackups(): Promise<BackupListItem[]> {
  const names = await readBackupNames();
  const parsed = names.flatMap((fileName) => {
    const info = parseBackupFileName(fileName);
    return info ? [{ fileName, ...info }] : [];
  });
  const items = await Promise.all(
    parsed.map(async ({ fileName, createdAt, reason }): Promise<BackupListItem> => {
      let summary: BackupListItem['summary'] = null;
      try {
        summary = readSummary(JSON.parse(await readBackupText(backupUri(fileName))));
      } catch {
        summary = null;
      }
      return { fileName, createdAt, reason, summary };
    }),
  );
  return items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

export async function deleteBackup(fileName: string): Promise<void> {
  await FileSystem.deleteAsync(backupUri(fileName), { idempotent: true });
}

export async function shareBackup(fileName: string): Promise<void> {
  await Sharing.shareAsync(backupUri(fileName), {
    mimeType: 'application/json',
    UTI: 'public.json',
    dialogTitle: 'Export backup',
  });
}

/**
 * Keeps the newest KEEP_BACKUPS plus the newest manual and pre-update backups;
 * `protectedName` (the restore source) is never deleted.
 */
export async function pruneBackups(protectedName?: string): Promise<void> {
  const names = await readBackupNames();
  for (const name of selectForDeletion(names, KEEP_BACKUPS, protectedName)) {
    await deleteBackup(name);
  }
}

/** Checks the size on disk first, so a huge picked file is never read into memory. */
export async function readBackupText(uri: string): Promise<string> {
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists) throw new UserFacingError('Backup file not found.');
  if (info.size > MAX_BACKUP_BYTES) throw new UserFacingError(TOO_LARGE);
  try {
    return await FileSystem.readAsStringAsync(uri);
  } catch (e) {
    // iOS decodes the file as UTF-8 and throws for binary files (e.g. a renamed PNG),
    // before parseBackup ever sees it. Any file we can't read as text isn't a backup.
    console.warn('Backup read failed', errorSummary(e));
    throw new UserFacingError(NOT_A_BACKUP);
  }
}

function knownCardIds(cardIds: string[]): Set<string> {
  const known = new Set<string>();
  for (const ids of chunk(cardIds)) {
    for (const row of db.select({ id: cards.id }).from(cards).where(inArray(cards.id, ids)).all()) {
      known.add(row.id);
    }
  }
  return known;
}

/** This device's names for the given set ids; ids it doesn't have are left out. */
function localSetNames(setIds: string[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const ids of chunk(setIds)) {
    const rows = db.select({ id: sets.id, name: sets.name }).from(sets).where(inArray(sets.id, ids)).all();
    for (const row of rows) names.set(row.id, row.name);
  }
  return names;
}

export interface RestoreOutcome {
  missing: MissingCards;
  /** The automatic backup of the replaced data; null when there was nothing to back up. */
  preRestoreFile: string | null;
}

/**
 * Replaces all user data with an already-validated backup. All-or-nothing:
 * the pre-restore backup is written first (a failure there aborts before any
 * change), then every write happens in one transaction.
 */
export async function restoreBackup(
  restore: RestoreData,
  opts: { sourceFileName?: string },
): Promise<RestoreOutcome> {
  const preRestoreFile = hasUserData() ? await createBackup('pre-restore') : null;

  // Cards missing from this catalogue would break foreign keys, so they are stripped first.
  const known = knownCardIds([...restoredCardIds(restore)]);
  // Missing sets are named from this device's catalogue where possible, not the file.
  const setNames = localSetNames(restore.sets.map((set) => set.id));
  const { restore: data, missing } = partitionForCatalogue(restore, known, setNames);

  // Sync callback with .all()/.run() only: drizzle's expo-sqlite transaction
  // commits as soon as the callback returns, so an awaited query would run
  // outside it and break the all-or-nothing guarantee. A throw rolls back.
  db.transaction((tx) => applyRestoreWrites(tx, data));

  // The restore is committed by now; a failed prune only leaves an extra file,
  // so it must not report the restore itself as failed.
  try {
    await pruneBackups(opts.sourceFileName);
  } catch (error) {
    console.warn('Backup pruning after restore failed', errorSummary(error));
  }
  useUiStore.getState().reset();
  return { missing, preRestoreFile };
}
