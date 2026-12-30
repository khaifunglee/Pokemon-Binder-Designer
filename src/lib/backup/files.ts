import { KEEP_BACKUPS, type BackupReason } from './format';

const PREFIX = 'grail-pages-backup-';
/** Backups made before the app was renamed. Read, never written: a user may still have one. */
const OLD_PREFIX = 'pokebinder-backup-';
// Anchored at the end because 'pre-restore' / 'pre-update' contain a hyphen.
const REASON_SUFFIX = /-(manual|pre-restore|pre-update)\.json$/;

export function backupFileName(createdAt: Date, reason: BackupReason): string {
  return nameWithPrefix(PREFIX, createdAt, reason);
}

function nameWithPrefix(prefix: string, createdAt: Date, reason: BackupReason): string {
  // ':' is not allowed in file names on some platforms.
  const time = createdAt.toISOString().replace(/:/g, '-');
  return `${prefix}${time}-${reason}.json`;
}

export function parseBackupFileName(
  name: string,
): { createdAt: Date; reason: BackupReason } | null {
  const prefix = [PREFIX, OLD_PREFIX].find((p) => name.startsWith(p));
  if (!prefix) return null;
  const suffix = REASON_SUFFIX.exec(name);
  if (!suffix) return null;

  const reason = suffix[1] as BackupReason;
  const timePart = name.slice(prefix.length, suffix.index);
  // Restore ':' in the time portion only (the date part uses '-' legitimately).
  const match = /^(\d{4}-\d{2}-\d{2}T)(\d{2})-(\d{2})-(\d{2}\.\d{3}Z)$/.exec(timePart);
  if (!match) return null;

  const createdAt = new Date(`${match[1]}${match[2]}:${match[3]}:${match[4]}`);
  if (Number.isNaN(createdAt.getTime())) return null;
  // Round-trip keeps parsing strict (rejects e.g. month 13 that Date might normalise).
  if (nameWithPrefix(prefix, createdAt, reason) !== name) return null;
  return { createdAt, reason };
}

/**
 * Names to delete so the newest `keep` backups remain, plus the newest manual and
 * the newest pre-update backup when they are older than those (so at most `keep + 2`).
 * Names that do not parse are never candidates, and `protectedName` (e.g. the
 * file being restored) is never returned even when it is old enough to be pruned.
 */
export function selectForDeletion(
  names: string[],
  keep: number = KEEP_BACKUPS,
  protectedName?: string,
): string[] {
  const parsed = names.flatMap((name) => {
    const info = parseBackupFileName(name);
    return info ? [{ name, time: info.createdAt.getTime(), reason: info.reason }] : [];
  });
  parsed.sort((a, b) => b.time - a.time);
  // The protected file occupies one of the `keep` slots rather than adding one.
  const protectedPresent = parsed.some((entry) => entry.name === protectedName);
  const candidates = parsed.filter((entry) => entry.name !== protectedName);
  const keepOthers = protectedPresent ? Math.max(keep - 1, 0) : keep;
  // Restores and updates each add a backup of their own, and must never push out
  // the newest pre-update one (the only copy of data from before a migration) or
  // the newest one the user made on purpose. Both are kept on top of `keep` when
  // they fall outside the newest.
  const newestOf = (reason: BackupReason) => parsed.find((entry) => entry.reason === reason)?.name;
  const alwaysKept = new Set([newestOf('manual'), newestOf('pre-update')]);
  return candidates
    .slice(keepOthers)
    .map((entry) => entry.name)
    .filter((name) => !alwaysKept.has(name));
}
