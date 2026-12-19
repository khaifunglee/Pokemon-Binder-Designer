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

/** v8 -> v9: migration 0008 adds binder kind/scope and template pocket columns. */
export function addTemplateColumns(data: BackupData): BackupData {
  return {
    ...data,
    // Every binder that existed before templates is a collection binder.
    binders: data.binders.map((binder) => ({ ...binder, kind: 'collection', template_scope: null })),
    slots: data.slots.map((slot) => ({ ...slot, dex_number: null, seen_card_id: null })),
  };
}

/** v9 -> v10: migration 0009 renames the 'colour' sort, adds group_order and colour overrides. */
export function addStep7Columns(data: BackupData): BackupData {
  return {
    ...data,
    binders: data.binders.map((binder) => ({
      ...binder,
      sort_strategy: binder.sort_strategy === 'colour' ? 'energy-type' : binder.sort_strategy,
      group_order: null,
    })),
    colourOverrides: data.colourOverrides ?? [],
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
  // Migration 0008: binders gain kind + template_scope, slots gain dex_number + seen_card_id.
  8: addTemplateColumns,
  // Migration 0009: 'colour' sort becomes 'energy-type'; binders gain group_order; cards gain colour_override.
  9: addStep7Columns,
  // Migration 0010: the 4x3 layout. No schema change, so backup data is untouched.
  10: (data) => data,
  // Migration 0011: Pokemon scopes and template extras. No column change; older artist scopes
  // without extras are filled in with extras: [] when the scope is parsed.
  11: (data) => data,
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
