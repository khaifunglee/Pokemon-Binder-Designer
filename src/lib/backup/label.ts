import type { BackupReason } from './format';

export const BACKUP_REASON_LABELS: Record<BackupReason, string> = {
  manual: 'Manual',
  'pre-restore': 'Before restore',
  'pre-update': 'Before app update',
};

/** "25 Nov 2026, 14:03" */
export function formatBackupDate(date: Date): string {
  const day = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const time = date.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `${day}, ${time}`;
}

/** "25 Nov 2026, 14:03 · Before app update" */
export function backupLabel(backup: { createdAt: Date; reason: BackupReason }): string {
  return `${formatBackupDate(backup.createdAt)} · ${BACKUP_REASON_LABELS[backup.reason]}`;
}
