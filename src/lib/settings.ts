export const PLACE_MARKS_OWNED_KEY = 'placeMarksOwned';
export const SHOW_VARIANT_BADGES_KEY = 'showVariantBadges';

/** Stored as 'true' / 'false'. An unsaved setting is on, so the default needs no seeding. */
export function parseBoolSetting(value: string | null): boolean {
  return value !== 'false';
}
