import { CURRENT_SCHEMA_VERSION, type BackupData, type RawRow } from './format';
import { upgradeToSpares } from './sparesUpgrade';

export type Upgrade = (data: BackupData) => BackupData;

function withoutColumn(row: RawRow, column: string): RawRow {
  const { [column]: _dropped, ...rest } = row;
  return rest;
}

/** v7 -> v8: migration 0007 drops the copy count columns, so their keys go too. */
export function dropCopyCounts(data: BackupData): BackupData {
  return {
    ...data,
    slots: data.slots.map((slot) => withoutColumn(slot, 'quantity')),
    collection: data.collection.map((row) => withoutColumn(row, 'quantity_owned')),
  };
}

/**
 * Key = from-version; UPGRADES[v] turns version-v data into version v+1.
 * upgrades.test.ts fails when a migration is added without a matching entry here.
 */
export const UPGRADES: Readonly<Record<number, Upgrade>> = {
  // Migration 0006: copy counts become owned + has_spares (the SQL does the same to live data).
  6: upgradeToSpares,
  // Migration 0007: drops slots.quantity and collection.quantity_owned (always 1 since 0006).
  7: dropCopyCounts,
};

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
