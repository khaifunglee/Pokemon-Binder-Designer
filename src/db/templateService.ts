import { and, asc, count, eq, inArray, isNotNull, max } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';

import { slotFingerprint, type FingerprintSlot } from '../lib/binder/fingerprint';
import { layoutSpec } from '../lib/binder/layout';
import { batchInstructions, computeMoves } from '../lib/binder/diff';
import { buildBinder } from '../lib/binder/provision';
import { growthFitsBackup } from '../lib/import/limits';
import { buildArtistIndex, type ArtistEntry } from '../lib/template/artists';
import {
  desiredCardId,
  ownedLookupFrom,
  pendingEntries,
  type PendingEntry,
  type TemplatePocket,
} from '../lib/template/ownership';
import { naturalOrderFingerprint, restoreOrderPlan } from '../lib/template/restoreOrder';
import {
  missingPocketKeys,
  naturalPocketKeys,
  outOfScopeIndexes,
  pocketKeyId,
  slotToPocketKey,
  withExtras,
  type PocketKey,
} from '../lib/template/pockets';
import {
  MAX_TEMPLATE_EXTRAS,
  extrasUseVariants,
  isFlexibleScope,
  parseTemplateScope,
  type FlexibleScope,
  type TemplateExtra,
  type TemplateScope,
} from '../lib/template/scope';
import { buildSpeciesIndex, emptySpeciesIndex, type SpeciesIndex } from '../lib/template/species';
import { errorSummary } from '../lib/errorSummary';
import { UserFacingError } from '../lib/userFacingError';
import { appendPagesForSlotsSync, type Tx } from './appendPages';
import { isFlexibleTemplateBinder } from './binderGuards';
import type { Db } from './client';
import type { TemplateMovePlan } from './movePlan';
import { binders, cards, collection, pages, sets, slots } from './schema';
import type { BinderLayout, BinderRow } from './schema';

const POKEMON_SUPERTYPE = 'Pokémon';

const TOO_BIG_MESSAGE =
  'This binder would be too big to back up. Pick a smaller scope or a larger layout.';
const EMPTY_MESSAGE = 'This binder would be empty. Try again after the card download finishes.';
const INVALID_SCOPE_MESSAGE = "This binder can't be made from that choice. Pick again.";

// Both caches are dropped whenever the catalogue changes (see catalogueVersion). The species
// index scans every Pokémon card; an artist scope's natural keys scan ~20k illustrated cards.
// Set scopes are never cached: master-set keys depend on cards.variants, which change (price-key
// top-up, manual variants, restore) without moving the card count or any ingest timestamp.
let cachedVersion: string | null = null;
let speciesCache: SpeciesIndex | null = null;
const naturalKeysByScope = new Map<string, readonly PocketKey[]>();
// A user moves between a handful of binders; more entries would only hold memory.
const MAX_CACHED_SCOPES = 8;

/** Test hook: the cache key can match across fresh in-memory databases. */
export function clearCatalogueCache(): void {
  cachedVersion = null;
  speciesCache = null;
  naturalKeysByScope.clear();
}

const scopeCardColumns = {
  id: cards.id,
  name: cards.name,
  supertype: cards.supertype,
  dexIds: cards.nationalPokedexNumbers,
  releaseDate: sets.releaseDate,
  setId: cards.setId,
  number: cards.number,
  variants: cards.variants,
  illustrator: cards.illustrator,
};

/**
 * Changes whenever cards are added, a set is (re-)ingested or a release date moves (artist order
 * uses release dates). Does not see variant changes: only the artist, Pokédex and
 * Pokémon complete-mode caches rely on it.
 */
async function catalogueVersion(db: Db): Promise<string> {
  const [{ cardCount }] = await db.select({ cardCount: count() }).from(cards);
  const [{ latest }] = await db.select({ latest: max(sets.cardsIngestedAt) }).from(sets);
  // Every set's release date, not just the newest: artist pockets are ordered by print date, so
  // a corrected date on any older set must invalidate the cached order. ~170 short rows.
  const releaseRows = await db
    .select({ id: sets.id, releaseDate: sets.releaseDate })
    .from(sets)
    .orderBy(asc(sets.id));
  const releases = releaseRows.map((row) => `${row.id}=${row.releaseDate}`).join(',');
  const latestMs = latest instanceof Date ? latest.getTime() : (latest ?? 0);
  return `${cardCount}:${latestMs}:${releases}`;
}

function scopeIdOf(scope: TemplateScope): string {
  return JSON.stringify(scope);
}

export interface ScopeCatalogue {
  scopeId: string;
  /** In-scope keys then appended extras. Shared with the cache: never mutate. */
  natural: readonly PocketKey[];
  /** The keys the scope itself defines, without extras. */
  inScope: readonly PocketKey[];
  /** `pocketKeyId`s of extras that got their own pocket (not already in scope). */
  extraIds: ReadonlySet<string>;
  /** Empty for set and artist scopes, whose card pockets never use it. */
  species: SpeciesIndex;
}

async function loadSpeciesIndex(db: Db): Promise<SpeciesIndex> {
  if (!speciesCache) {
    const pokemonCards = await db
      .select(scopeCardColumns)
      .from(cards)
      .innerJoin(sets, eq(cards.setId, sets.id))
      .where(eq(cards.supertype, POKEMON_SUPERTYPE));
    speciesCache = buildSpeciesIndex(pokemonCards);
  }
  return speciesCache;
}

/** Cache key without extras, so adding an extra never rescans the catalogue. */
function inScopeCacheKey(scope: TemplateScope): string {
  return scope.type === 'artist' || scope.type === 'pokemon'
    ? JSON.stringify({ ...scope, extras: [] })
    : scopeIdOf(scope);
}

function cacheInScopeKeys(cacheKey: string, keys: readonly PocketKey[]): void {
  if (naturalKeysByScope.size >= MAX_CACHED_SCOPES) {
    const oldest = naturalKeysByScope.keys().next().value;
    if (oldest !== undefined) naturalKeysByScope.delete(oldest);
  }
  naturalKeysByScope.set(cacheKey, keys);
}

async function readScopeCardsByIds(db: Db, cardIds: readonly string[]) {
  const rows = [];
  // Chunked to stay under SQLite's bound-parameter limit.
  for (let i = 0; i < cardIds.length; i += 500) {
    rows.push(
      ...(await db
        .select(scopeCardColumns)
        .from(cards)
        .innerJoin(sets, eq(cards.setId, sets.id))
        .where(inArray(cards.id, cardIds.slice(i, i + 500)))),
    );
  }
  return rows;
}

async function loadInScope(
  db: Db,
  scope: TemplateScope,
): Promise<{ inScope: readonly PocketKey[]; species: SpeciesIndex }> {
  if (scope.type === 'pokedex') {
    const species = await loadSpeciesIndex(db);
    // Pokédex keys come from the species index alone: a short loop over the dex range.
    return { inScope: naturalPocketKeys(scope, [], species), species };
  }

  if (scope.type === 'pokemon') {
    const species = await loadSpeciesIndex(db);
    // Master keys depend on cards.variants, which change without moving the catalogue version
    // (see the set note above), so only complete mode is cached.
    const cacheKey = inScopeCacheKey(scope);
    const cached = scope.mode === 'complete' ? naturalKeysByScope.get(cacheKey) : undefined;
    if (cached) return { inScope: cached, species };
    const scopeCards = await readScopeCardsByIds(db, species.cardIdsByDex.get(scope.dex) ?? []);
    const inScope = naturalPocketKeys(scope, scopeCards, species);
    if (scope.mode === 'complete') cacheInScopeKeys(cacheKey, inScope);
    return { inScope, species };
  }

  const species = emptySpeciesIndex();
  const cacheKey = inScopeCacheKey(scope);
  const cached = scope.type === 'artist' ? naturalKeysByScope.get(cacheKey) : undefined;
  if (cached) return { inScope: cached, species };

  const where =
    scope.type === 'set' ? eq(cards.setId, scope.setId) : isNotNull(cards.illustrator);
  const scopeCards = await db
    .select(scopeCardColumns)
    .from(cards)
    .innerJoin(sets, eq(cards.setId, sets.id))
    .where(where);
  const inScope = naturalPocketKeys(scope, scopeCards, species);
  // A set query is a few hundred rows filtered by set_id, so it is recomputed on every load.
  if (scope.type === 'artist') cacheInScopeKeys(cacheKey, inScope);
  return { inScope, species };
}

/** Extras whose card is missing from the catalogue get no pocket (it may arrive in a later sync). */
async function knownExtrasOf(db: Db, scope: TemplateScope): Promise<TemplateExtra[]> {
  if ((scope.type !== 'artist' && scope.type !== 'pokemon') || scope.extras.length === 0) return [];
  const wanted = [...new Set(scope.extras.map((extra) => extra.cardId))];
  const known = new Set<string>();
  for (let i = 0; i < wanted.length; i += 500) {
    const rows = await db
      .select({ id: cards.id })
      .from(cards)
      .where(inArray(cards.id, wanted.slice(i, i + 500)));
    for (const row of rows) known.add(row.id);
  }
  return scope.extras.filter((extra) => known.has(extra.cardId));
}

export async function loadScopeCatalogue(db: Db, scope: TemplateScope): Promise<ScopeCatalogue> {
  const version = await catalogueVersion(db);
  if (version !== cachedVersion) {
    clearCatalogueCache();
    cachedVersion = version;
  }
  const scopeId = scopeIdOf(scope);
  const { inScope, species } = await loadInScope(db, scope);
  const natural = withExtras(inScope, await knownExtrasOf(db, scope));
  // withExtras skips keys already in scope, so everything past inScope.length is an extra pocket.
  const extraIds = new Set(natural.slice(inScope.length).map(pocketKeyId));
  return { scopeId, natural, inScope, extraIds, species };
}

/** Reuses a catalogue the caller already loaded for this scope (one load per screen reload). */
async function catalogueFor(
  db: Db,
  scope: TemplateScope,
  given: ScopeCatalogue | undefined,
): Promise<ScopeCatalogue> {
  if (given && given.scopeId === scopeIdOf(scope)) return given;
  return loadScopeCatalogue(db, scope);
}

/** The catalogue for a template binder's scope, to pass to sync and state in one reload. */
export async function loadBinderCatalogue(db: Db, binderId: string): Promise<ScopeCatalogue> {
  const { scope } = readTemplateBinder(db, binderId);
  return loadScopeCatalogue(db, scope);
}

// Only dex pockets read the species index, so other scopes skip the catalogue entirely.
async function speciesForScope(db: Db, scope: TemplateScope): Promise<SpeciesIndex> {
  if (scope.type !== 'pokedex') return emptySpeciesIndex();
  return (await loadScopeCatalogue(db, scope)).species;
}

export async function listArtists(db: Db): Promise<ArtistEntry[]> {
  const rows = await db
    .select({ illustrator: cards.illustrator })
    .from(cards)
    .where(isNotNull(cards.illustrator));
  return buildArtistIndex(rows.map((row) => row.illustrator));
}

function slotValuesForKey(key: PocketKey): {
  cardId: string | null;
  variant: string | null;
  dexNumber: number | null;
} {
  if (key.kind === 'card') return { cardId: key.cardId, variant: key.variant, dexNumber: null };
  if (key.kind === 'dex') return { cardId: null, variant: null, dexNumber: key.dex };
  return { cardId: null, variant: null, dexNumber: null };
}

/** Throws the too-big UserFacingError when growing by `pagesToAdd` would break the backup limits. */
export function assertGrowthFitsSync(tx: Tx, binderId: string | null, pagesToAdd: number, slotsPerPage: number): void {
  const [{ slotRows }] = tx.select({ slotRows: count() }).from(slots).all();
  let lastPageIndex: number | null = null;
  if (binderId !== null) {
    [{ lastPageIndex }] = tx
      .select({ lastPageIndex: max(pages.pageIndex) })
      .from(pages)
      .where(eq(pages.binderId, binderId))
      .all();
  }
  if (!growthFitsBackup({ existingSlotRows: slotRows, lastPageIndex, pagesToAdd, slotsPerPage })) {
    throw new UserFacingError(TOO_BIG_MESSAGE);
  }
}

function readOwned(tx: Tx) {
  return ownedLookupFrom(
    tx.select({ cardId: collection.cardId, variant: collection.variant }).from(collection).all(),
  );
}

export async function createTemplateBinder(
  db: Db,
  input: { name: string; layout: BinderLayout; scope: TemplateScope },
): Promise<string> {
  // Readers and the backup validator reject a scope that fails the parser, so storing one would
  // leave a binder that can't open and a backup that can't be made.
  const scope = parseTemplateScope(input.scope);
  if (!scope) throw new UserFacingError(INVALID_SCOPE_MESSAGE);
  const { natural: keys, species } = await loadScopeCatalogue(db, scope);
  if (keys.length === 0) throw new UserFacingError(EMPTY_MESSAGE);

  const { slotsPerPage } = layoutSpec(input.layout);
  const pageCount = Math.ceil(keys.length / slotsPerPage);
  const provision = buildBinder(
    { name: input.name, layout: input.layout, sortStrategy: 'custom', pageCount },
    randomUUID,
  );
  const binder = { ...provision.binder, kind: 'template' as const, templateScope: scope };

  return db.transaction((tx) => {
    // Checked before any write so a refused creation leaves nothing behind.
    assertGrowthFitsSync(tx, null, pageCount, slotsPerPage);
    const owned = readOwned(tx);

    const slotRows = provision.slots.map((slot, ordinal) => {
      // Slots past the last key stay as `none` filler on the last page.
      const key: PocketKey = ordinal < keys.length ? keys[ordinal] : { kind: 'none' };
      const values = slotValuesForKey(key);
      const pocket: TemplatePocket = {
        slotId: slot.id,
        ordinal,
        key,
        chaseCardId: null,
        seenCardId: null,
      };
      return { ...slot, ...values, seenCardId: desiredCardId(pocket, owned, species) };
    });

    tx.insert(binders).values(binder).run();
    tx.insert(pages).values(provision.pages).run();
    // One page of slots per insert keeps the bound-parameter count small.
    for (const page of provision.pages) {
      tx.insert(slots)
        .values(slotRows.filter((slot) => slot.pageId === page.id))
        .run();
    }
    return binder.id;
  });
}

/** The binder's slot rows in page/slot order: what pockets and the restore fingerprint are read from. */
export function readTemplateSlotRowsSync(tx: Tx | Db, binderId: string): FingerprintSlot[] {
  return tx
    .select({
      slotId: slots.id,
      cardId: slots.cardId,
      variant: slots.variant,
      dexNumber: slots.dexNumber,
      seenCardId: slots.seenCardId,
    })
    .from(slots)
    .innerJoin(pages, eq(slots.pageId, pages.id))
    .where(eq(pages.binderId, binderId))
    .orderBy(asc(pages.pageIndex), asc(slots.slotIndex))
    .all();
}

function pocketsFromRows(rows: readonly FingerprintSlot[], scopeType: TemplateScope['type']): TemplatePocket[] {
  return rows.map((row, ordinal) => {
    const key = slotToPocketKey(row, scopeType);
    return {
      slotId: row.slotId,
      ordinal,
      key,
      // Only dex pockets use slots.card_id as a chase card; card pockets use it as identity.
      chaseCardId: key.kind === 'dex' ? row.cardId : null,
      seenCardId: row.seenCardId,
    };
  });
}

function readPocketsSync(tx: Tx | Db, binder: BinderRow, scopeType: TemplateScope['type']): TemplatePocket[] {
  return pocketsFromRows(readTemplateSlotRowsSync(tx, binder.id), scopeType);
}

function readTemplateBinder(tx: Tx | Db, binderId: string): { binder: BinderRow; scope: TemplateScope } {
  const [binder] = tx.select().from(binders).where(eq(binders.id, binderId)).all();
  if (!binder) throw new Error(`binder ${binderId} not found`);
  const scope = binder.kind === 'template' ? parseTemplateScope(binder.templateScope) : null;
  if (!scope) throw new Error(`binder ${binderId} is not a template binder`);
  return { binder, scope };
}

export async function syncTemplatePockets(
  db: Db,
  binderId: string,
  catalogue?: ScopeCatalogue,
): Promise<{ pocketsAdded: number }> {
  const { scope } = readTemplateBinder(db, binderId);
  const { natural } = await catalogueFor(db, scope, catalogue);

  return db.transaction((tx) => ({ pocketsAdded: appendMissingPocketsSync(tx, binderId, natural) }));
}

/** Appends pockets for natural keys the binder lacks; returns how many were added. */
function appendMissingPocketsSync(tx: Tx, binderId: string, natural: readonly PocketKey[]): number {
  const { binder, scope } = readTemplateBinder(tx, binderId);
  const pockets = readPocketsSync(tx, binder, scope.type);
  const missing = missingPocketKeys(
    pockets.map((pocket) => pocket.key),
    natural,
  );
  if (missing.length === 0) return 0;

  const { slotsPerPage } = layoutSpec(binder.layout);
  // Only unkeyed slots at the very end of the last page are free to reuse.
  const lastPageStart = Math.max(0, pockets.length - slotsPerPage);
  let firstFreeOrdinal = pockets.length;
  while (firstFreeOrdinal > lastPageStart && pockets[firstFreeOrdinal - 1].key.kind === 'none') {
    firstFreeOrdinal--;
  }
  const reusableSlotIds = pockets.slice(firstFreeOrdinal).map((pocket) => pocket.slotId);
  const reusedCount = Math.min(reusableSlotIds.length, missing.length);
  const appendCount = missing.length - reusedCount;
  const pagesToAdd = Math.ceil(appendCount / slotsPerPage);

  // Checked before any write: past these limits the next backup would not restore.
  assertGrowthFitsSync(tx, binderId, pagesToAdd, slotsPerPage);

  const targetSlotIds = reusableSlotIds.slice(0, reusedCount);
  if (appendCount > 0) {
    for (const slotId of appendPagesForSlotsSync(tx, binderId, appendCount)) {
      targetSlotIds.push(slotId);
    }
  }
  // seenCardId stays null so an already-owned new card shows up as "Put in".
  missing.forEach((key, i) => {
    tx.update(slots)
      .set({ ...slotValuesForKey(key), seenCardId: null })
      .where(eq(slots.id, targetSlotIds[i]))
      .run();
  });
  // No updated_at bump: this runs on its own when the catalogue grows, and the home list's
  // "Last modified" order must only change for things the user did.
  return missing.length;
}

export const ALREADY_IN_BINDER_MESSAGE = 'Already in this binder.';
const EXTRAS_FULL_MESSAGE = `This binder already has ${MAX_TEMPLATE_EXTRAS} added cards.`;

function readFlexibleBinder(tx: Tx | Db, binderId: string): { binder: BinderRow; scope: FlexibleScope } {
  const { binder, scope } = readTemplateBinder(tx, binderId);
  if (!isFlexibleScope(scope)) throw new Error(`binder ${binderId} does not take added cards`);
  return { binder, scope };
}

function writeScopeSync(tx: Tx, binderId: string, scope: FlexibleScope): void {
  // Same guard as restore: never store a scope that would not parse back.
  if (!parseTemplateScope(scope)) throw new Error('refusing to store an invalid template scope');
  tx.update(binders).set({ templateScope: scope, updatedAt: new Date() }).where(eq(binders.id, binderId)).run();
}

/** Adds a hand-added card (one pocket per chosen variant in a Pokémon master set) at the end. */
export async function addTemplateExtra(
  db: Db,
  binderId: string,
  cardId: string,
  variant: string | null,
): Promise<void> {
  const { scope } = readFlexibleBinder(db, binderId);
  const [card] = await db.select({ variants: cards.variants }).from(cards).where(eq(cards.id, cardId));
  if (!card) throw new Error(`card ${cardId} not found`);
  if (extrasUseVariants(scope)) {
    // A card with no variants gets one variant-less pocket, like set master templates.
    const valid = variant === null ? card.variants.length === 0 : card.variants.includes(variant);
    if (!valid) throw new Error(`variant ${String(variant)} is not one of the card's variants`);
  } else if (variant !== null) {
    throw new Error('this binder does not use variants for added cards');
  }
  const { inScope } = await loadScopeCatalogue(db, scope);

  db.transaction((tx) => {
    // A concurrent add may have landed while the catalogue loaded, so decide on the stored scope.
    const { binder, scope: current } = readFlexibleBinder(tx, binderId);
    const newKey: PocketKey = { kind: 'card', cardId, variant };
    const newId = pocketKeyId(newKey);
    const pocketIds = new Set(readPocketsSync(tx, binder, current.type).map((pocket) => pocketKeyId(pocket.key)));
    const alreadyThere = withExtras(inScope, current.extras).some((key) => pocketKeyId(key) === newId);
    if (alreadyThere || pocketIds.has(newId)) throw new UserFacingError(ALREADY_IN_BINDER_MESSAGE);
    if (current.extras.length >= MAX_TEMPLATE_EXTRAS) throw new UserFacingError(EXTRAS_FULL_MESSAGE);

    const extras = [...current.extras, { cardId, variant }];
    writeScopeSync(tx, binderId, { ...current, extras });
    appendMissingPocketsSync(tx, binderId, withExtras(inScope, extras));
  });
}

/** Empties the pocket of a hand-added card and drops it from the scope; other pockets stay put. */
export async function removeTemplateExtra(db: Db, binderId: string, slotId: string): Promise<void> {
  const { scope } = readFlexibleBinder(db, binderId);
  const { inScope } = await loadScopeCatalogue(db, scope);

  db.transaction((tx) => {
    // Decide on the scope stored now: a concurrent write may have changed the extras while the
    // catalogue loaded.
    const { binder, scope: current } = readFlexibleBinder(tx, binderId);
    const pocket = readPocketsSync(tx, binder, current.type).find((candidate) => candidate.slotId === slotId);
    if (!pocket) throw new Error(`slot ${slotId} is not in binder ${binderId}`);
    const keyId = pocketKeyId(pocket.key);
    const inScopeNow = inScope.some((key) => pocketKeyId(key) === keyId);
    const isStoredExtra = current.extras.some(
      (extra) => pocketKeyId({ kind: 'card', cardId: extra.cardId, variant: extra.variant }) === keyId,
    );
    if (inScopeNow || !isStoredExtra) throw new Error('only added cards can be removed');

    const extras = current.extras.filter(
      (extra) => pocketKeyId({ kind: 'card', cardId: extra.cardId, variant: extra.variant }) !== keyId,
    );
    tx.update(slots).set({ cardId: null, variant: null, seenCardId: null }).where(eq(slots.id, slotId)).run();
    writeScopeSync(tx, binderId, { ...current, extras });
  });
}

/**
 * A drag on a flexible template: the two pockets trade their whole contents (card, variant and
 * sleeve marker), so ownership and the physical sleeves stay with their cards.
 */
export function swapTemplatePockets(db: Db, binderId: string, slotIdA: string, slotIdB: string): void {
  if (slotIdA === slotIdB) return;
  db.transaction((tx) => {
    const { binder } = readTemplateBinder(tx, binderId);
    if (!isFlexibleTemplateBinder(binder)) throw new Error('only flexible templates can be rearranged');
    const rows = readTemplateSlotRowsSync(tx, binderId);
    const a = rows.find((row) => row.slotId === slotIdA);
    const b = rows.find((row) => row.slotId === slotIdB);
    if (!a || !b) throw new Error('both pockets must be in this binder');
    const write = (slotId: string, from: FingerprintSlot) =>
      tx
        .update(slots)
        .set({ cardId: from.cardId, variant: from.variant, seenCardId: from.seenCardId })
        .where(eq(slots.id, slotId))
        .run();
    write(a.slotId, b);
    write(b.slotId, a);
    tx.update(binders).set({ sortStrategy: 'custom', updatedAt: new Date() }).where(eq(binders.id, binderId)).run();
  });
}

export interface TemplateState {
  binder: BinderRow;
  scope: TemplateScope;
  pockets: TemplatePocket[];
  /** Keyed by slotId: the card the pocket should show given what is owned now. */
  shownCardId: Map<string, string | null>;
  pending: PendingEntry[];
  /** Slot ids of pockets outside the scope's current natural keys. */
  outOfScope: Set<string>;
  /** Slot ids of pockets added as extras: the only ones the user can remove. */
  removableSlotIds: Set<string>;
  speciesNameByDex: Map<number, string>;
}

export async function getTemplateState(
  db: Db,
  binderId: string,
  catalogue?: ScopeCatalogue,
): Promise<TemplateState> {
  return (await readTemplateState(db, binderId, catalogue)).state;
}

/** The state plus the slot rows its pockets came from, so restore can fingerprint that exact read. */
async function readTemplateState(
  db: Db,
  binderId: string,
  catalogue?: ScopeCatalogue,
): Promise<{ state: TemplateState; slotRows: FingerprintSlot[] }> {
  const { binder, scope } = readTemplateBinder(db, binderId);
  const { natural, extraIds, species } = await catalogueFor(db, scope, catalogue);
  const slotRows = readTemplateSlotRowsSync(db, binderId);
  const pockets = pocketsFromRows(slotRows, scope.type);
  const owned = ownedLookupFrom(
    await db.select({ cardId: collection.cardId, variant: collection.variant }).from(collection),
  );

  const shownCardId = new Map<string, string | null>();
  for (const pocket of pockets) {
    shownCardId.set(pocket.slotId, desiredCardId(pocket, owned, species));
  }

  const outOfScope = new Set<string>();
  for (const index of outOfScopeIndexes(
    pockets.map((pocket) => pocket.key),
    natural,
  )) {
    outOfScope.add(pockets[index].slotId);
  }

  const removableSlotIds = new Set(
    pockets.filter((pocket) => extraIds.has(pocketKeyId(pocket.key))).map((pocket) => pocket.slotId),
  );

  return {
    state: {
      binder,
      scope,
      pockets,
      shownCardId,
      pending: pendingEntries(pockets, owned, species),
      outOfScope,
      removableSlotIds,
      speciesNameByDex: species.nameByDex,
    },
    slotRows,
  };
}

export interface PocketToggleUndo {
  slotId: string;
  cardId: string;
  variant: string;
  /** The collection state before the toggle; null = not owned. */
  previous: { spares: boolean } | null;
}

function binderIdForSlot(tx: Tx | Db, slotId: string): string {
  const [row] = tx
    .select({ binderId: pages.binderId })
    .from(slots)
    .innerJoin(pages, eq(slots.pageId, pages.id))
    .where(eq(slots.id, slotId))
    .all();
  if (!row) throw new Error(`slot ${slotId} not found`);
  return row.binderId;
}

function touchBinderSync(tx: Tx, binderId: string): void {
  tx.update(binders).set({ updatedAt: new Date() }).where(eq(binders.id, binderId)).run();
}

function writeOwnedStateSync(
  tx: Tx,
  cardId: string,
  variant: string,
  state: { spares: boolean } | null,
): void {
  if (state === null) {
    tx.delete(collection)
      .where(and(eq(collection.cardId, cardId), eq(collection.variant, variant)))
      .run();
    return;
  }
  tx.insert(collection)
    .values({ cardId, variant, hasSpares: state.spares })
    .onConflictDoUpdate({
      target: [collection.cardId, collection.variant],
      set: { hasSpares: state.spares },
    })
    .run();
}

function readOwnedState(tx: Tx, cardId: string, variant: string): { spares: boolean } | null {
  const [row] = tx
    .select({ hasSpares: collection.hasSpares })
    .from(collection)
    .where(and(eq(collection.cardId, cardId), eq(collection.variant, variant)))
    .all();
  return row ? { spares: row.hasSpares } : null;
}

/** Marks the pocket as acknowledged at whatever it should show now. */
function recomputeSeenSync(tx: Tx, slotId: string, species: SpeciesIndex): void {
  const { binder, scope } = readTemplateBinder(tx, binderIdForSlot(tx, slotId));
  const pocket = readPocketsSync(tx, binder, scope.type).find((p) => p.slotId === slotId);
  if (!pocket) return;
  const desired = desiredCardId(pocket, readOwned(tx), species);
  tx.update(slots).set({ seenCardId: desired }).where(eq(slots.id, slotId)).run();
}

async function speciesForSlot(db: Db, slotId: string): Promise<SpeciesIndex> {
  const { scope } = readTemplateBinder(db, binderIdForSlot(db, slotId));
  return speciesForScope(db, scope);
}

/**
 * The UI only sends a pocket's own card, but the service is the last line before a
 * collection write, so it refuses anything else (backlog #27). Dex pockets never flip:
 * their cards are ticked from the species screen.
 */
function assertPocketTarget(tx: Tx, slotId: string, cardId: string, variant: string): void {
  const { scope } = readTemplateBinder(tx, binderIdForSlot(tx, slotId));
  // One slot row, not the whole binder: an artist binder can hold ~1,800 pockets.
  const [slot] = tx
    .select({ cardId: slots.cardId, variant: slots.variant, dexNumber: slots.dexNumber })
    .from(slots)
    .where(eq(slots.id, slotId))
    .all();
  const key = slot ? slotToPocketKey(slot, scope.type) : null;
  if (!key || key.kind !== 'card' || key.cardId !== cardId) {
    throw new Error('card does not belong to this pocket');
  }
  if (key.variant !== null) {
    if (key.variant !== variant) throw new Error('variant does not belong to this pocket');
    return;
  }
  const [card] = tx.select({ variants: cards.variants }).from(cards).where(eq(cards.id, cardId)).all();
  // Same fallback as pocketTapAction: a card with no variant flags offers 'normal'.
  const allowed = card && card.variants.length > 0 ? card.variants : ['normal'];
  if (!allowed.includes(variant)) throw new Error('variant does not belong to this card');
}

/**
 * Flips owned for a pocket's card + variant, reading the current state inside the
 * transaction. The UI's owned snapshot can lag a fast second tap; the database can't.
 */
export async function flipPocketOwned(
  db: Db,
  slotId: string,
  cardId: string,
  variant: string,
): Promise<{ owned: boolean; undo: PocketToggleUndo }> {
  const species = await speciesForSlot(db, slotId);
  return db.transaction((tx) => {
    assertPocketTarget(tx, slotId, cardId, variant);
    const previous = readOwnedState(tx, cardId, variant);
    const owned = previous === null;
    writeOwnedStateSync(tx, cardId, variant, owned ? { spares: false } : null);
    recomputeSeenSync(tx, slotId, species);
    touchBinderSync(tx, binderIdForSlot(tx, slotId));
    return { owned, undo: { slotId, cardId, variant, previous } };
  });
}

export async function undoPocketToggle(db: Db, undo: PocketToggleUndo): Promise<void> {
  const species = await speciesForSlot(db, undo.slotId);
  db.transaction((tx) => {
    // Absolute write: the card may have changed elsewhere since the toggle.
    writeOwnedStateSync(tx, undo.cardId, undo.variant, undo.previous);
    recomputeSeenSync(tx, undo.slotId, species);
    touchBinderSync(tx, binderIdForSlot(tx, undo.slotId));
  });
}

export async function acknowledgePending(db: Db, binderId: string): Promise<void> {
  const { scope } = readTemplateBinder(db, binderId);
  const species = await speciesForScope(db, scope);
  db.transaction((tx) => {
    const { binder } = readTemplateBinder(tx, binderId);
    const owned = readOwned(tx);
    for (const pocket of readPocketsSync(tx, binder, scope.type)) {
      const desired = desiredCardId(pocket, owned, species);
      if (desired !== pocket.seenCardId) {
        tx.update(slots).set({ seenCardId: desired }).where(eq(slots.id, pocket.slotId)).run();
      }
    }
  });
}

/** Acknowledges one pocket, e.g. after the user changed its species' cards from the pocket itself. */
export async function acknowledgePocket(db: Db, slotId: string): Promise<void> {
  const species = await speciesForSlot(db, slotId);
  db.transaction((tx) => recomputeSeenSync(tx, slotId, species));
}

export async function setChaseCard(db: Db, slotId: string, cardId: string | null): Promise<void> {
  const { binder, scope } = readTemplateBinder(db, binderIdForSlot(db, slotId));
  const pocket = readPocketsSync(db, binder, scope.type).find((p) => p.slotId === slotId);
  if (!pocket || pocket.key.kind !== 'dex') throw new Error('chase cards apply to Pokédex pockets only');
  if (cardId !== null) {
    const species = await speciesForScope(db, scope);
    if (!species.cardIdsByDex.get(pocket.key.dex)?.includes(cardId)) {
      throw new Error('chase card is not of this species');
    }
  }
  db.transaction((tx) => {
    tx.update(slots).set({ cardId }).where(eq(slots.id, slotId)).run();
    touchBinderSync(tx, binder.id);
  });
}

/**
 * Brings a binder's pockets up to date with the catalogue. A binder that can't grow still has
 * pockets worth reading, so a refused sync isn't fatal (useTemplateSpread's reload treats it the
 * same way). Anything else propagates.
 */
export async function syncPocketsTolerant(
  db: Db,
  binderId: string,
  catalogue: ScopeCatalogue,
): Promise<void> {
  try {
    await syncTemplatePockets(db, binderId, catalogue);
  } catch (e) {
    if (!(e instanceof UserFacingError) || e.message !== TOO_BIG_MESSAGE) throw e;
    console.warn('Pockets read without new pockets', errorSummary(e));
  }
}

async function readRestorePlan(db: Db, binderId: string) {
  const catalogue = await loadBinderCatalogue(db, binderId);
  // The binder list's menu opens Restore order without opening the binder, so sync here too:
  // both entry points then plan over the same pockets.
  await syncPocketsTolerant(db, binderId, catalogue);
  const { state, slotRows } = await readTemplateState(db, binderId, catalogue);
  if (state.pending.length > 0) throw new UserFacingError('Put away your new cards first.');
  const naturalFingerprint = naturalOrderFingerprint(catalogue.natural);
  return {
    state,
    plan: restoreOrderPlan(state.pockets, catalogue.natural),
    naturalFingerprint,
    // Slots alone miss a reordered catalogue, so the natural order is part of the fingerprint.
    fingerprint: `${slotFingerprint(slotRows)}|${naturalFingerprint}`,
  };
}

/**
 * The move list for Restore order. Its fingerprint covers the pockets the plan was built from;
 * hand it back to applyTemplateRestore so Done applies exactly the plan the user followed.
 */
export async function computeTemplateRestorePlan(db: Db, binderId: string): Promise<TemplateMovePlan> {
  const { state, plan, fingerprint } = await readRestorePlan(db, binderId);
  const { slotsPerPage } = layoutSpec(state.binder.layout);

  const seenIds = [
    ...new Set(state.pockets.map((p) => p.seenCardId).filter((id): id is string => id !== null)),
  ];
  const nameById = new Map<string, string>();
  // Chunked to stay under SQLite's bound-parameter limit.
  for (let i = 0; i < seenIds.length; i += 500) {
    const rows = await db
      .select({ id: cards.id, name: cards.name })
      .from(cards)
      .where(inArray(cards.id, seenIds.slice(i, i + 500)));
    for (const row of rows) nameById.set(row.id, row.name);
  }
  const nameByOrdinal = new Map<number, string>();
  for (const pocket of state.pockets) {
    if (pocket.seenCardId === null) continue;
    nameByOrdinal.set(pocket.ordinal, nameById.get(pocket.seenCardId) ?? pocket.seenCardId);
  }

  const steps = computeMoves(plan.diffPockets, plan.targetSources);
  const movingCount = steps.reduce((n, s) => n + (s.kind === 'place' ? 1 : s.ring.length), 0);
  return {
    instructions: batchInstructions(steps, slotsPerPage),
    slotsPerPage,
    pagesToAdd: 0,
    nameByOrdinal,
    movingCount,
    fingerprint,
  };
}

/**
 * Applies Restore order only if the pockets still match `expectedFingerprint` (from
 * computeTemplateRestorePlan); otherwise it writes nothing and returns 'stale'. Pockets
 * unchanged means the re-read plan is the one the user was shown.
 */
export async function applyTemplateRestore(
  db: Db,
  binderId: string,
  expectedFingerprint: string,
): Promise<'applied' | 'stale'> {
  const { state, plan, fingerprint, naturalFingerprint } = await readRestorePlan(db, binderId);
  if (fingerprint !== expectedFingerprint) return 'stale';
  return db.transaction((tx) => {
    // Re-read inside the transaction: a write during the awaits above would otherwise slip through.
    if (`${slotFingerprint(readTemplateSlotRowsSync(tx, binderId))}|${naturalFingerprint}` !== expectedFingerprint) {
      return 'stale';
    }
    // Slot ids stay; only what each slot holds changes, so the binder keeps its page layout.
    plan.order.forEach((source, i) => {
      const values = slotValuesForKey(source.key);
      tx.update(slots)
        .set({
          ...values,
          // Dex pockets carry their chase card along in slots.card_id.
          cardId: source.key.kind === 'dex' ? source.chaseCardId : values.cardId,
          seenCardId: source.seenCardId,
        })
        .where(eq(slots.id, state.pockets[i].slotId))
        .run();
    });
    tx.update(binders).set({ updatedAt: new Date() }).where(eq(binders.id, binderId)).run();
    return 'applied';
  });
}
