/**
 * Whether startup writes a pre-update backup before running migrations.
 * Fresh installs (null) have nothing to back up, and schemas older than `min`
 * predate tables a backup restores into, so both go straight to migrate.
 */
export function shouldBackUpBeforeMigrate(
  applied: number | null,
  current: number,
  min: number,
  hasData: boolean,
): boolean {
  if (applied === null) return false;
  return applied < current && applied >= min && hasData;
}
