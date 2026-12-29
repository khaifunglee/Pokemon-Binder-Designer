export const PLACE_MARKS_OWNED_KEY = 'placeMarksOwned';
export const SHOW_VARIANT_BADGES_KEY = 'showVariantBadges';

/** Stored as 'true' / 'false'. An unsaved setting is on, so the default needs no seeding. */
export function parseBoolSetting(value: string | null): boolean {
  return value !== 'false';
}

// Home list choices. Stored in app_settings but not backed up: they are UI preferences.
export const HOME_FILTER_KEY = 'homeFilter';
export const HOME_SORT_KEY = 'homeSort';

export const HOME_FILTERS = ['all', 'template', 'collection'] as const;
export const HOME_SORTS = ['modified', 'created', 'name'] as const;
export type HomeFilter = (typeof HOME_FILTERS)[number];
export type HomeSort = (typeof HOME_SORTS)[number];

export function parseHomeFilter(value: string | null): HomeFilter {
  return HOME_FILTERS.find((filter) => filter === value) ?? 'all';
}

export function parseHomeSort(value: string | null): HomeSort {
  return HOME_SORTS.find((sort) => sort === value) ?? 'modified';
}

// Set once the first import has suggested a backup. Not backed up: it is about this phone.
export const BACKUP_SUGGESTED_KEY = 'backupSuggested';
