import { CURRENT_SCHEMA_VERSION, type BackupData } from './format';

export type Upgrade = (data: BackupData) => BackupData;

/**
 * Key = from-version; UPGRADES[v] turns version-v data into version v+1.
 * Empty today: MIN and CURRENT schema versions are both 6. upgrades.test.ts
 * fails when a migration is added without a matching entry here.
 */
export const UPGRADES: Readonly<Record<number, Upgrade>> = {};

export function upgradeData(
  data: BackupData,
  fromVersion: number,
  toVersion: number = CURRENT_SCHEMA_VERSION,
): BackupData {
  let upgraded = data;
  for (let version = fromVersion; version < toVersion; version++) {
    const step = UPGRADES[version];
    // Fail loudly: silently skipping a step would restore data in the wrong shape.
    if (!step) throw new Error(`No backup upgrade from schema version ${version}`);
    upgraded = step(upgraded);
  }
  return upgraded;
}
