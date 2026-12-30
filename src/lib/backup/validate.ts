import {
  BINDER_KINDS,
  BINDER_LAYOUTS,
  SORT_STRATEGIES,
  type BinderKind,
  type BinderLayout,
  type binders,
  type collection,
  type pages,
  type slots,
  type SortStrategy,
  type VisualTheme,
} from '../../db/schema';
import {
  COLOUR_GROUP_KEYS,
  GROUPED_STRATEGIES,
  defaultGroupOrder,
  type ColourGroupKey,
  type GroupOrder,
  type GroupedStrategy,
} from '../binder/groupKeys';
import { layoutSpec } from '../binder/layout';
import { isSupportedCurrency } from '../currency';
import { MAX_DEX_NUMBER_ACCEPTED, parseTemplateScope, type TemplateScope } from '../template/scope';
import { KNOWN_VARIANTS } from '../tcgdex/mappers';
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
import { isBoundedString, isId, isShownText } from './fieldRules';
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
  colourOverrides: { cardId: string; group: ColourGroupKey }[];
  settings: { key: string; value: string }[];
  sets: BackupSet[];
}

export type ParseResult =
  | { ok: true; backup: BackupFile; restore: RestoreData }
  | { ok: false; reason: string };

export const NOT_A_BACKUP = "This file isn't a Grail Pages backup.";
const TOO_NEW = 'This backup is from a newer version of the app. Update the app, then restore.';
const TOO_OLD = "This backup is from an older version of the app and can't be restored.";
const TOO_LARGE = 'This file is too large to be a Grail Pages backup.';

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
export const MAX_ROWS = 100_000;
// Page ordinal maths loses precision on huge indexes; far above any real binder.
export const MAX_PAGE_INDEX = 99_999;
// #RRGGBB or #RRGGBBAA only, so a theme value can never carry a url() or other CSS.
// Every array in BackupData; checked against MAX_ROWS before the upgrade chain runs.
const UPGRADED_TABLES = [
  'binders',
  'pages',
  'slots',
  'collection',
  'manualVariants',
] as const satisfies readonly (keyof BackupData)[];
const ACCENT_COLOR_PATTERN = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;
const ISO_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const BACKUP_REASONS: readonly BackupReason[] = ['manual', 'pre-restore', 'pre-update'];
const THEME_KEYS: readonly (keyof VisualTheme)[] = ['coverImageUri', 'accentColor'];

export const BINDER_COLUMNS = [
  'id',
  'name',
  'layout',
  'kind',
  'template_scope',
  'sort_strategy',
  'visual_theme',
  'variant_stacking',
  'group_order',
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
  'condition',
  'dex_number',
  'seen_card_id',
] as const;
export const COLLECTION_COLUMNS = [
  'card_id',
  'variant',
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

/** kind and template_scope must agree: only template binders carry a scope. */
function parseKindAndScope(row: PlainObject): { kind: BinderKind; templateScope: TemplateScope | null } {
  if (!includes<BinderKind>(BINDER_KINDS, row.kind)) damaged('binders: kind invalid');
  if (row.kind === 'collection') {
    if (row.template_scope !== null) damaged('binders: template_scope on a collection binder');
    return { kind: 'collection', templateScope: null };
  }
  // The column is JSON text, so an object here was not written by the app.
  const templateScope = typeof row.template_scope === 'string' ? parseTemplateScope(row.template_scope) : null;
  if (templateScope === null) damaged('binders: template_scope invalid');
  return { kind: 'template', templateScope };
}

/**
 * The column is JSON text. Stored exactly as the file says (not normalised): the sort repairs
 * a stale order itself. Only draggable keys are valid, so a tail key or typo is damage.
 */
function parseGroupOrder(value: unknown): GroupOrder | null {
  if (value === null) return null;
  if (typeof value !== 'string') damaged('binders: group_order invalid');
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    damaged('binders: group_order invalid');
  }
  if (!isPlainObject(parsed)) damaged('binders: group_order invalid');
  const order: GroupOrder = {};
  for (const strategy of Object.keys(parsed)) {
    if (!includes<GroupedStrategy>(GROUPED_STRATEGIES, strategy)) {
      damaged('binders: group_order strategy unknown');
    }
    const keys = parsed[strategy];
    if (!Array.isArray(keys)) damaged('binders: group_order keys invalid');
    const allowed = defaultGroupOrder(strategy);
    const seen: string[] = [];
    for (const key of keys) {
      if (typeof key !== 'string' || !allowed.includes(key)) {
        damaged('binders: group_order key unknown');
      }
      if (seen.includes(key)) damaged('binders: group_order key duplicated');
      seen.push(key);
    }
    order[strategy] = seen;
  }
  return order;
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
  const { kind, templateScope } = parseKindAndScope(row);
  return {
    id: row.id,
    name: row.name,
    layout: row.layout,
    kind,
    templateScope,
    sortStrategy: row.sort_strategy,
    visualTheme: parseVisualTheme(row.visual_theme),
    variantStacking: row.variant_stacking === 1,
    groupOrder: parseGroupOrder(row.group_order),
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

function requireDexNumber(value: unknown): number {
  if (!isInteger(value) || value < 1 || value > MAX_DEX_NUMBER_ACCEPTED) {
    damaged('slots: dex_number invalid');
  }
  return value;
}

function requireSeenCardId(value: unknown): string {
  if (!isId(value)) damaged('slots: seen_card_id invalid');
  return value;
}

function parseSlot(value: unknown): typeof slots.$inferInsert {
  const row = requireColumns(value, 'slots', SLOT_COLUMNS);
  if (!isId(row.id)) damaged('slots: id invalid');
  if (!isId(row.page_id)) damaged('slots: page_id invalid');
  if (!isInteger(row.slot_index)) damaged('slots: slot_index not an integer');
  const dexNumber = row.dex_number === null ? null : requireDexNumber(row.dex_number);
  const seenCardId = row.seen_card_id === null ? null : requireSeenCardId(row.seen_card_id);
  if (row.card_id === null) {
    // An empty pocket carries no card details.
    if (row.variant !== null || row.condition !== null) {
      damaged('slots: empty pocket has card details');
    }
    // An empty pocket can only have been acknowledged as a Pokédex pocket (no chase card).
    if (seenCardId !== null && dexNumber === null) {
      damaged('slots: seen_card_id on an empty pocket without dex_number');
    }
    return {
      id: row.id,
      pageId: row.page_id,
      slotIndex: row.slot_index,
      cardId: null,
      variant: null,
      condition: null,
      dexNumber,
      seenCardId,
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
    condition: row.condition,
    dexNumber,
    seenCardId,
  };
}

function parseCollectionRow(value: unknown): typeof collection.$inferInsert {
  const row = requireColumns(value, 'collection', COLLECTION_COLUMNS);
  if (!isId(row.card_id)) damaged('collection: card_id invalid');
  return {
    cardId: row.card_id,
    variant: requireVariant(row.variant, 'collection'),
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

/** Fixes only: a card's colour group chosen by the user. Cached colours are not backed up. */
function parseColourOverrides(value: unknown): RestoreData['colourOverrides'] {
  const seen = new Set<string>();
  return requireArray(value, 'colourOverrides').map((entry) => {
    const row = requireColumns(entry, 'colourOverrides', ['card_id', 'colour_override']);
    if (!isId(row.card_id)) damaged('colourOverrides: card_id invalid');
    if (seen.has(row.card_id)) damaged('colourOverrides: duplicate card_id');
    seen.add(row.card_id);
    if (!includes<ColourGroupKey>(COLOUR_GROUP_KEYS, row.colour_override)) {
      damaged('colourOverrides: colour_override invalid');
    }
    return { cardId: row.card_id, group: row.colour_override };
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

  const binderById = new Map(restore.binders.map((binder) => [binder.id, binder]));
  const binderByPage = new Map<string, (typeof restore.binders)[number]>();
  for (const page of restore.pages) {
    const binder = binderById.get(page.binderId);
    if (binder === undefined) damaged('pages: binder_id not found');
    binderByPage.set(page.id, binder);
  }
  const pocketsByPage = new Map<string, number>();
  for (const slot of restore.slots) {
    const binder = binderByPage.get(slot.pageId);
    if (binder === undefined) damaged('slots: page_id not found');
    if (slot.slotIndex < 0 || slot.slotIndex >= layoutSpec(binder.layout).slotsPerPage) {
      damaged('slots: slot_index out of range');
    }
    checkTemplateColumns(slot, binder);
    pocketsByPage.set(slot.pageId, (pocketsByPage.get(slot.pageId) ?? 0) + 1);
  }
  // The app always writes every pocket of a page, and the grid code assumes it. Indexes are
  // unique and in range by now, so a lower count means missing pockets.
  for (const [pageId, binder] of binderByPage) {
    if ((pocketsByPage.get(pageId) ?? 0) < layoutSpec(binder.layout).slotsPerPage) {
      damaged('pages: fewer pockets than the layout');
    }
  }
}

/**
 * What templateService writes: only Pokedex template pockets have dex_number, and only template
 * pockets (set, artist and Pokemon ones alike, for the acknowledged card) have seen_card_id.
 */
function checkTemplateColumns(
  slot: RestoreData['slots'][number],
  binder: RestoreData['binders'][number],
): void {
  if (slot.dexNumber != null && binder.templateScope?.type !== 'pokedex') {
    damaged('slots: dex_number outside a pokedex template');
  }
  if (slot.seenCardId != null && binder.kind !== 'template') {
    damaged('slots: seen_card_id on a collection binder');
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
  // Size-check the tables first: upgrade work grows with row count, so a crafted file could stall it.
  for (const table of UPGRADED_TABLES) requireArray(file.data[table], table);
  // Rows are re-checked below; the upgrade chain only reshapes data.
  const data = upgradeData(file.data as unknown as BackupData, schemaVersion);

  const restore: RestoreData = {
    binders: requireArray(data.binders, 'binders').map(parseBinder),
    pages: requireArray(data.pages, 'pages').map(parsePage),
    slots: requireArray(data.slots, 'slots').map(parseSlot),
    collection: requireArray(data.collection, 'collection').map(parseCollectionRow),
    manualVariants: parseManualVariants(data.manualVariants),
    colourOverrides: parseColourOverrides(data.colourOverrides),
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
      colourOverrides: restore.colourOverrides.map(({ cardId, group }) => ({
        card_id: cardId,
        colour_override: group,
      })),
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
