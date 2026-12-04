import {
  BINDER_LAYOUTS,
  SORT_STRATEGIES,
  type BinderLayout,
  type binders,
  type collection,
  type pages,
  type slots,
  type SortStrategy,
  type VisualTheme,
} from '../../db/schema';
import { layoutSpec } from '../binder/layout';
import { MAX_COPIES } from '../binder/limits';
import { isSupportedCurrency } from '../currency';
import { KNOWN_VARIANTS } from '../tcgdex/mappers';
import { hasDeceptiveCharacters } from '../text';
import {
  BACKUP_FORMAT,
  CURRENT_SCHEMA_VERSION,
  MAX_BACKUP_BYTES,
  MIN_SCHEMA_VERSION,
  BOOLEAN_SETTING_KEYS,
  USER_SETTING_KEYS,
  type BackupData,
  type BackupFile,
  type BackupReason,
  type BackupSet,
  type RawRow,
} from './format';
import { upgradeData } from './upgrades';

/**
 * A backup file can arrive from anywhere (Files, AirDrop), so everything in it
 * is untrusted. parseBackup validates the whole file and fails closed before
 * restore writes anything.
 */

export interface RestoreData {
  binders: (typeof binders.$inferInsert)[];
  pages: (typeof pages.$inferInsert)[];
  slots: (typeof slots.$inferInsert)[];
  collection: (typeof collection.$inferInsert)[];
  manualVariants: { cardId: string; variants: string[] }[];
  settings: { key: string; value: string }[];
  sets: BackupSet[];
}

export type ParseResult =
  | { ok: true; backup: BackupFile; restore: RestoreData }
  | { ok: false; reason: string };

export const NOT_A_BACKUP = "This file isn't a PokéBinder backup.";
const TOO_NEW = 'This backup is from a newer version of the app. Update the app, then restore.';
const TOO_OLD = "This backup is from an older version of the app and can't be restored.";
const TOO_LARGE = 'This file is too large to be a PokéBinder backup.';

const MAX_ID_LENGTH = 200;
const MAX_NAME_LENGTH = 200;
// Looser than the 200 the app now writes: older duplicateBinder appended " (copy)" with no cap.
const MAX_BINDER_NAME_LENGTH = 1000;
const MAX_SETTING_LENGTH = 200;
const MAX_CONDITION_LENGTH = 40;
const MAX_APP_VERSION_LENGTH = 40;
const MAX_THEME_VALUE_LENGTH = 2000;
// Largest millisecond value a JS Date can hold (ECMAScript time range).
const MAX_DATE_MS = 8.64e15;
// Caps the work a crafted file can make us do; far above any real collection.
const MAX_ROWS = 100_000;
// Page ordinal maths loses precision on huge indexes; far above any real binder.
const MAX_PAGE_INDEX = 99_999;
// #RRGGBB or #RRGGBBAA only, so a theme value can never carry a url() or other CSS.
const ACCENT_COLOR_PATTERN = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;
const ISO_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const BACKUP_REASONS: readonly BackupReason[] = ['manual', 'pre-restore', 'pre-update'];
const THEME_KEYS: readonly (keyof VisualTheme)[] = ['coverImageUri', 'accentColor'];

export const BINDER_COLUMNS = [
  'id',
  'name',
  'layout',
  'sort_strategy',
  'visual_theme',
  'variant_stacking',
  'created_at',
  'updated_at',
] as const;
export const PAGE_COLUMNS = ['id', 'binder_id', 'page_index'] as const;
export const SLOT_COLUMNS = [
  'id',
  'page_id',
  'slot_index',
  'card_id',
  'variant',
  'quantity',
  'condition',
] as const;
export const COLLECTION_COLUMNS = [
  'card_id',
  'variant',
  'quantity_owned',
  'has_spares',
] as const;

/** Carries a content-free detail ("table: field rule") up to parseBackup. */
class DamagedError extends Error {}

function damaged(detail: string): never {
  throw new DamagedError(detail);
}

type PlainObject = Record<string, unknown>;

function isPlainObject(value: unknown): value is PlainObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Own-key checks only, so inherited or `__proto__` keys never count as fields.
function hasOwn(object: PlainObject, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function isBoundedString(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.length <= maxLength;
}

/** Text shown as the user's own words: no controls or bidi tricks from a crafted file. */
function isShownText(value: unknown, maxLength: number): value is string {
  return isBoundedString(value, maxLength) && !hasDeceptiveCharacters(value);
}

function isId(value: unknown): value is string {
  return isBoundedString(value, MAX_ID_LENGTH) && value.length > 0;
}

function includes<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value);
}

function requireArray(value: unknown, table: string): unknown[] {
  if (!Array.isArray(value)) damaged(`${table}: not a list`);
  if (value.length > MAX_ROWS) damaged(`${table}: too many rows`);
  return value;
}

/** Exactly these columns, as own keys: missing or extra ones are both damage. */
function requireColumns(value: unknown, table: string, columns: readonly string[]): PlainObject {
  if (!isPlainObject(value)) damaged(`${table}: row is not an object`);
  for (const column of columns) {
    if (!hasOwn(value, column)) damaged(`${table}: ${column} missing`);
  }
  // All columns are present, so any extra own key (JSON.parse stores even
  // "__proto__" as one) makes the count differ.
  if (Object.keys(value).length !== columns.length) damaged(`${table}: unknown column`);
  return value;
}

// Capped at MAX_COPIES: every app write path is, and an uncapped slot quantity
// would make unstacking create one pocket per copy.
function requireQuantity(value: unknown, table: string, field: string): number {
  if (!isInteger(value)) damaged(`${table}: ${field} not an integer`);
  if (value < 1 || value > MAX_COPIES) damaged(`${table}: ${field} out of range`);
  return value;
}

function requireFlag(value: unknown, table: string, field: string): boolean {
  if (value !== 0 && value !== 1) damaged(`${table}: ${field} invalid`);
  return value === 1;
}

function requireTimestamp(value: unknown, field: string): Date {
  // Above MAX_DATE_MS `new Date` is Invalid Date, which SQLite would store as NULL.
  if (!isInteger(value) || value < 0 || value > MAX_DATE_MS) damaged(`binders: ${field} invalid`);
  return new Date(value);
}

// Every app path (flags, price keys, manual add) emits only KNOWN_VARIANTS, and
// restore merges these into cards.variants, so a crafted file must not add others.
function requireVariant(value: unknown, table: string): string {
  if (!includes(KNOWN_VARIANTS, value)) damaged(`${table}: variant invalid`);
  return value;
}

function parseVisualTheme(value: unknown): VisualTheme | null {
  if (value === null) return null;
  if (typeof value !== 'string') damaged('binders: visual_theme invalid');
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    damaged('binders: visual_theme invalid');
  }
  if (!isPlainObject(parsed)) {
    damaged('binders: visual_theme invalid');
  }
  const theme: VisualTheme = {};
  for (const key of Object.keys(parsed)) {
    if (!includes(THEME_KEYS, key)) damaged('binders: visual_theme unknown key');
    const themeValue = parsed[key];
    if (!isBoundedString(themeValue, MAX_THEME_VALUE_LENGTH)) {
      damaged('binders: visual_theme invalid');
    }
    if (key === 'coverImageUri') {
      // Dropped, not restored: no feature renders it yet, and a shared backup could
      // point it at a remote tracking URL. Validate it here once something renders it.
      continue;
    }
    if (!ACCENT_COLOR_PATTERN.test(themeValue)) damaged('binders: visual_theme invalid');
    theme[key] = themeValue;
  }
  return theme;
}

function parseBinder(value: unknown): typeof binders.$inferInsert {
  const row = requireColumns(value, 'binders', BINDER_COLUMNS);
  if (!isId(row.id)) damaged('binders: id invalid');
  if (!isShownText(row.name, MAX_BINDER_NAME_LENGTH)) damaged('binders: name invalid');
  if (!includes<BinderLayout>(BINDER_LAYOUTS, row.layout)) damaged('binders: layout invalid');
  if (!includes<SortStrategy>(SORT_STRATEGIES, row.sort_strategy)) {
    damaged('binders: sort_strategy invalid');
  }
  if (row.variant_stacking !== 0 && row.variant_stacking !== 1) {
    damaged('binders: variant_stacking invalid');
  }
  return {
    id: row.id,
    name: row.name,
    layout: row.layout,
    sortStrategy: row.sort_strategy,
    visualTheme: parseVisualTheme(row.visual_theme),
    variantStacking: row.variant_stacking === 1,
    createdAt: requireTimestamp(row.created_at, 'created_at'),
    updatedAt: requireTimestamp(row.updated_at, 'updated_at'),
  };
}

function parsePage(value: unknown): typeof pages.$inferInsert {
  const row = requireColumns(value, 'pages', PAGE_COLUMNS);
  if (!isId(row.id)) damaged('pages: id invalid');
  if (!isId(row.binder_id)) damaged('pages: binder_id invalid');
  if (!isInteger(row.page_index) || row.page_index < 0 || row.page_index > MAX_PAGE_INDEX) {
    damaged('pages: page_index invalid');
  }
  return { id: row.id, binderId: row.binder_id, pageIndex: row.page_index };
}

function parseSlot(value: unknown): typeof slots.$inferInsert {
  const row = requireColumns(value, 'slots', SLOT_COLUMNS);
  if (!isId(row.id)) damaged('slots: id invalid');
  if (!isId(row.page_id)) damaged('slots: page_id invalid');
  if (!isInteger(row.slot_index)) damaged('slots: slot_index not an integer');
  const quantity = requireQuantity(row.quantity, 'slots', 'quantity');
  if (row.card_id === null) {
    // An empty pocket carries no card details.
    if (row.variant !== null || row.condition !== null) {
      damaged('slots: empty pocket has card details');
    }
    return {
      id: row.id,
      pageId: row.page_id,
      slotIndex: row.slot_index,
      cardId: null,
      variant: null,
      quantity,
      condition: null,
    };
  }
  if (!isId(row.card_id)) damaged('slots: card_id invalid');
  const variant = row.variant === null ? null : requireVariant(row.variant, 'slots');
  if (row.condition !== null && !isShownText(row.condition, MAX_CONDITION_LENGTH)) {
    damaged('slots: condition invalid');
  }
  return {
    id: row.id,
    pageId: row.page_id,
    slotIndex: row.slot_index,
    cardId: row.card_id,
    variant,
    quantity,
    condition: row.condition,
  };
}

function parseCollectionRow(value: unknown): typeof collection.$inferInsert {
  const row = requireColumns(value, 'collection', COLLECTION_COLUMNS);
  if (!isId(row.card_id)) damaged('collection: card_id invalid');
  return {
    cardId: row.card_id,
    variant: requireVariant(row.variant, 'collection'),
    quantityOwned: requireQuantity(row.quantity_owned, 'collection', 'quantity_owned'),
    // SQLite stores the boolean as 0/1; anything else is not something the app wrote.
    hasSpares: requireFlag(row.has_spares, 'collection', 'has_spares'),
  };
}

function parseManualVariants(value: unknown): RestoreData['manualVariants'] {
  const seen = new Set<string>();
  return requireArray(value, 'manualVariants').map((entry) => {
    const row = requireColumns(entry, 'manualVariants', ['card_id', 'manual_variants']);
    if (!isId(row.card_id)) damaged('manualVariants: card_id invalid');
    if (seen.has(row.card_id)) damaged('manualVariants: duplicate card_id');
    seen.add(row.card_id);
    if (!Array.isArray(row.manual_variants)) damaged('manualVariants: manual_variants invalid');
    const variants: string[] = [];
    for (const variant of row.manual_variants) {
      if (!includes(KNOWN_VARIANTS, variant)) damaged('manualVariants: unknown variant');
      if (variants.includes(variant)) damaged('manualVariants: duplicate variant');
      variants.push(variant);
    }
    return { cardId: row.card_id, variants };
  });
}

/** Only allowlisted user settings restore; sync bookkeeping is dropped on purpose. */
function parseSettings(value: unknown): RestoreData['settings'] {
  if (!isPlainObject(value)) damaged('settings: not an object');
  const settings: RestoreData['settings'] = [];
  for (const key of USER_SETTING_KEYS) {
    if (!hasOwn(value, key)) continue;
    const settingValue = value[key];
    if (!isBoundedString(settingValue, MAX_SETTING_LENGTH)) damaged(`settings: ${key} invalid`);
    // A boolean setting that is neither string means a corrupt file, not a newer app.
    if (
      (BOOLEAN_SETTING_KEYS as readonly string[]).includes(key) &&
      settingValue !== 'true' &&
      settingValue !== 'false'
    ) {
      damaged(`settings: ${key} invalid`);
    }
    // Dropped, not damaged: another app version might support a currency this one doesn't.
    if (key === 'displayCurrency' && !isSupportedCurrency(settingValue)) continue;
    settings.push({ key, value: settingValue });
  }
  return settings;
}

function parseSets(value: unknown): BackupSet[] {
  const seen = new Set<string>();
  return requireArray(value, 'sets').map((entry) => {
    const row = requireColumns(entry, 'sets', ['id', 'name', 'cardIds']);
    if (!isId(row.id)) damaged('sets: id invalid');
    if (seen.has(row.id)) damaged('sets: duplicate id');
    seen.add(row.id);
    if (!isBoundedString(row.name, MAX_NAME_LENGTH)) damaged('sets: name invalid');
    const cardIds = requireArray(row.cardIds, 'sets');
    if (!cardIds.every(isId)) damaged('sets: cardIds invalid');
    return { id: row.id, name: row.name, cardIds: cardIds as string[] };
  });
}

function requireUnique(keys: Iterable<string>, detail: string): void {
  const seen = new Set<string>();
  for (const key of keys) {
    if (seen.has(key)) damaged(detail);
    seen.add(key);
  }
}

// JSON.stringify of a pair can't collide the way naive concatenation can.
function pairKey(a: string | number, b: string | number | null | undefined): string {
  return JSON.stringify([a, b]);
}

function checkReferences(restore: RestoreData): void {
  requireUnique(
    restore.binders.map((binder) => binder.id),
    'binders: duplicate id',
  );
  requireUnique(
    restore.pages.map((page) => page.id),
    'pages: duplicate id',
  );
  requireUnique(
    restore.slots.map((slot) => slot.id),
    'slots: duplicate id',
  );
  requireUnique(
    restore.pages.map((page) => pairKey(page.binderId, page.pageIndex)),
    'pages: duplicate page_index in binder',
  );
  requireUnique(
    restore.slots.map((slot) => pairKey(slot.pageId, slot.slotIndex)),
    'slots: duplicate slot_index on page',
  );
  requireUnique(
    restore.collection.map((row) => pairKey(row.cardId, row.variant)),
    'collection: duplicate card_id and variant',
  );

  const layoutByBinder = new Map(restore.binders.map((binder) => [binder.id, binder.layout]));
  const layoutByPage = new Map<string, BinderLayout>();
  for (const page of restore.pages) {
    const layout = layoutByBinder.get(page.binderId);
    if (layout === undefined) damaged('pages: binder_id not found');
    layoutByPage.set(page.id, layout);
  }
  for (const slot of restore.slots) {
    const layout = layoutByPage.get(slot.pageId);
    if (layout === undefined) damaged('slots: page_id not found');
    if (slot.slotIndex < 0 || slot.slotIndex >= layoutSpec(layout).slotsPerPage) {
      damaged('slots: slot_index out of range');
    }
  }
}

/** Exactly what Date.prototype.toISOString writes, for a date that exists. */
function isIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_TIMESTAMP_PATTERN.test(value)) return false;
  const ms = Date.parse(value);
  // The round trip rejects dates the pattern allows but the calendar doesn't (2026-02-30).
  return !Number.isNaN(ms) && new Date(ms).toISOString() === value;
}

function checkMetadata(file: PlainObject): void {
  if (!isIsoTimestamp(file.createdAt)) damaged('file: createdAt invalid');
  if (!includes(BACKUP_REASONS, file.reason)) damaged('file: reason invalid');
  if (!isBoundedString(file.appVersion, MAX_APP_VERSION_LENGTH)) {
    damaged('file: appVersion invalid');
  }
  const summary = file.summary;
  if (
    !isPlainObject(summary) ||
    !isInteger(summary.binders) ||
    summary.binders < 0 ||
    !isInteger(summary.cards) ||
    summary.cards < 0
  ) {
    damaged('file: summary invalid');
  }
}

function parseValidated(file: PlainObject, schemaVersion: number): ParseResult {
  checkMetadata(file);
  if (!isPlainObject(file.data)) damaged('file: data missing');
  // Rows are re-checked below; the upgrade chain only reshapes data.
  const data = upgradeData(file.data as unknown as BackupData, schemaVersion);

  const restore: RestoreData = {
    binders: requireArray(data.binders, 'binders').map(parseBinder),
    pages: requireArray(data.pages, 'pages').map(parsePage),
    slots: requireArray(data.slots, 'slots').map(parseSlot),
    collection: requireArray(data.collection, 'collection').map(parseCollectionRow),
    manualVariants: parseManualVariants(data.manualVariants),
    settings: parseSettings(data.settings),
    sets: parseSets(file.sets),
  };
  checkReferences(restore);

  const backup: BackupFile = {
    format: BACKUP_FORMAT,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdAt: file.createdAt as string,
    reason: file.reason as BackupReason,
    appVersion: file.appVersion as string,
    // Rebuilt so extra keys in the file's summary don't ride along.
    summary: {
      binders: (file.summary as BackupFile['summary']).binders,
      cards: (file.summary as BackupFile['summary']).cards,
    },
    sets: restore.sets,
    data: {
      binders: data.binders as RawRow[],
      pages: data.pages as RawRow[],
      slots: data.slots as RawRow[],
      collection: data.collection as RawRow[],
      manualVariants: data.manualVariants,
      settings: Object.fromEntries(restore.settings.map(({ key, value }) => [key, value])),
    },
  };
  return { ok: true, backup, restore };
}

export function parseBackup(text: string): ParseResult {
  if (text.length > MAX_BACKUP_BYTES) return { ok: false, reason: TOO_LARGE };

  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return { ok: false, reason: NOT_A_BACKUP };
  }
  if (!isPlainObject(file) || file.format !== BACKUP_FORMAT) {
    return { ok: false, reason: NOT_A_BACKUP };
  }
  const schemaVersion = file.schemaVersion;
  if (!isInteger(schemaVersion)) return { ok: false, reason: NOT_A_BACKUP };
  if (schemaVersion > CURRENT_SCHEMA_VERSION) return { ok: false, reason: TOO_NEW };
  if (schemaVersion < MIN_SCHEMA_VERSION) return { ok: false, reason: TOO_OLD };

  try {
    return parseValidated(file, schemaVersion);
  } catch (error) {
    if (error instanceof DamagedError) {
      return { ok: false, reason: `This backup is damaged: ${error.message}.` };
    }
    // A missing upgrade step or any other surprise: fail closed, never half-restore.
    return { ok: false, reason: 'This backup is damaged: file: could not be read.' };
  }
}
