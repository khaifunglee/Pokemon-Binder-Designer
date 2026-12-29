import type { DatabaseSync } from 'node:sqlite';

import { buildBackup } from '../../lib/backup/build';
import {
  CURRENT_SCHEMA_VERSION,
  MIN_SCHEMA_VERSION,
  USER_SETTING_KEYS,
  type RawRow,
} from '../../lib/backup/format';
import { partitionForCatalogue } from '../../lib/backup/missing';
import { parseBackup } from '../../lib/backup/validate';
import { layoutSpec } from '../../lib/binder/layout';
import { parseTemplateScope } from '../../lib/template/scope';
import { readRawExport, type RawReader } from '../rawExport';
import { applyRestoreWrites } from '../restoreWrites';
import type { BinderLayout } from '../schema';
import { openTestDb, setSettingRaw, type TestDb } from './helpers/nodeSqliteDb';

/**
 * A user can meet a new app version two ways: the database is migrated in place, or a backup
 * made by the old version is restored. Both must end with the same data, for every old version.
 */

const OLD_VERSIONS = Array.from(
  { length: CURRENT_SCHEMA_VERSION - MIN_SCHEMA_VERSION },
  (_, index) => MIN_SCHEMA_VERSION + index,
);

// The schema version at which each feature first existed (migrations applied).
const HAS_SPARES = 7;
const COPY_COUNTS_DROPPED = 8;
const HAS_TEMPLATES = 9;
const HAS_STEP7_SORTS = 10;
const HAS_4X3 = 11;
const HAS_EXTRAS = 12;

const CARD_IDS = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'];
const CREATED = 1_700_000_000_000;

function insert(raw: DatabaseSync, table: string, row: RawRow): void {
  const columns = Object.keys(row);
  raw
    .prepare(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    )
    .run(...Object.values(row));
}

/** The same cards on the old device and the new one; no user data. */
function seedCardCatalogue(raw: DatabaseSync): void {
  insert(raw, 'sets', {
    id: 'set1',
    name: 'Set',
    series: 'Series',
    printed_total: 7,
    total: 7,
    release_date: '2026-01-01',
  });
  for (const id of CARD_IDS) {
    insert(raw, 'cards', {
      id,
      name: id,
      set_id: 'set1',
      number: id,
      supertype: 'Pokémon',
      types: '[]',
      national_pokedex_numbers: '[]',
      variants: '["normal","holofoil","reverseHolofoil"]',
    });
  }
}

type Pocket = Partial<
  Record<'card_id' | 'variant' | 'condition' | 'seen_card_id', string> &
    Record<'dex_number' | 'quantity', number>
>;

/**
 * Writes a binder with every pocket of every page. `pockets` is keyed "page:slot". Pages go in
 * last first, so nothing can pass by relying on row order.
 */
function seedUserBinder(
  raw: DatabaseSync,
  version: number,
  binder: RawRow & { id: string; layout: BinderLayout },
  pockets: Record<string, Pocket>,
  pageCount = 1,
): void {
  insert(raw, 'binders', {
    name: `Binder ${binder.id}`,
    sort_strategy: 'custom',
    variant_stacking: 0,
    created_at: CREATED,
    updated_at: CREATED + 1,
    ...binder,
  });
  for (let page = pageCount - 1; page >= 0; page--) {
    const pageId = `${binder.id}-p${page}`;
    insert(raw, 'pages', { id: pageId, binder_id: binder.id, page_index: page });
    for (let slot = 0; slot < layoutSpec(binder.layout).slotsPerPage; slot++) {
      const { quantity, ...pocket } = pockets[`${page}:${slot}`] ?? {};
      insert(raw, 'slots', {
        id: `${pageId}-s${slot}`,
        page_id: pageId,
        slot_index: slot,
        ...pocket,
        ...(version < COPY_COUNTS_DROPPED ? { quantity: quantity ?? 1 } : {}),
      });
    }
  }
}

function seedCollectionBinders(raw: DatabaseSync, version: number): void {
  const sorts =
    version < HAS_STEP7_SORTS
      ? ['custom', 'master-set', 'colour', 'pokedex', 'rarity']
      : ['custom', 'master-set', 'energy-type', 'colour-gradient', 'pokedex', 'rarity'];
  const layouts: BinderLayout[] = ['3x3', '2x2', '3x4', '4x4'];
  if (version >= HAS_4X3) layouts.push('4x3');

  sorts.forEach((sort, index) => {
    const groupOrder: Record<string, string> = {
      rarity: JSON.stringify({ rarity: ['gold', 'common', 'rare'] }),
      'energy-type': JSON.stringify({ 'energy-type': ['water', 'fire'] }),
      'colour-gradient': JSON.stringify({ 'colour-gradient': ['blue', 'red'] }),
    };
    seedUserBinder(
      raw,
      version,
      {
        id: `b-${sort}`,
        layout: layouts[index % layouts.length],
        sort_strategy: sort,
        ...(index === 0 ? { visual_theme: JSON.stringify({ accentColor: '#112233' }) } : {}),
        ...(version >= HAS_STEP7_SORTS && groupOrder[sort] ? { group_order: groupOrder[sort] } : {}),
      },
      {
        '0:0': { card_id: 'c1', variant: 'normal', condition: 'NM' },
        '0:1': { card_id: 'c1', variant: 'holofoil' },
        '0:2': { card_id: 'c2' },
        ...(index === 0 ? { '1:3': { card_id: 'c5', variant: 'normal', quantity: 4 } } : {}),
      },
      index === 0 ? 2 : 1,
    );
  });

  seedUserBinder(
    raw,
    version,
    { id: 'b-stack', layout: '3x3', variant_stacking: 1 },
    {
      '0:4': { card_id: 'c1', variant: 'normal' },
      '0:6': { card_id: 'c2' },
      '0:7': { card_id: 'c2', variant: 'holofoil' },
      // Before migration 0006 a stacking binder could still hold two variants of one card.
      '1:0': {
        card_id: 'c1',
        variant: version < HAS_SPARES ? 'holofoil' : 'normal',
        condition: 'LP',
      },
      '1:1': { card_id: 'c1', variant: 'normal', quantity: 3 },
    },
    2,
  );
}

function seedTemplateBinders(raw: DatabaseSync, version: number): void {
  const template = (id: string, layout: BinderLayout, scope: object) => ({
    id,
    layout,
    kind: 'template',
    template_scope: JSON.stringify(scope),
  });

  seedUserBinder(raw, version, template('t-set', '2x2', { type: 'set', setId: 'set1', mode: 'complete' }), {
    '0:0': { card_id: 'c1', variant: 'normal', seen_card_id: 'c1' },
    '0:1': { card_id: 'c2', variant: 'normal' },
  });
  seedUserBinder(raw, version, template('t-dex', '3x3', { type: 'pokedex', from: 1, to: 9 }), {
    '0:0': { card_id: 'c3', variant: 'holofoil', dex_number: 1, seen_card_id: 'c2' },
    // An acknowledged Pokédex pocket whose chase card is gone: seen, but empty.
    '0:1': { dex_number: 2, seen_card_id: 'c4' },
    '0:2': { dex_number: 3 },
  });
  // Apps before version 12 wrote artist scopes with no extras key.
  const artist = { type: 'artist', artist: 'Ken Sugimori' };
  seedUserBinder(
    raw,
    version,
    template(
      't-artist',
      '3x3',
      version < HAS_EXTRAS ? artist : { ...artist, extras: [{ cardId: 'c6', variant: null }] },
    ),
    { '0:0': { card_id: 'c4', variant: 'reverseHolofoil', seen_card_id: 'c4' } },
  );
  if (version >= HAS_EXTRAS) {
    seedUserBinder(
      raw,
      version,
      template('t-pokemon', '3x3', {
        type: 'pokemon',
        dex: 1,
        mode: 'master',
        extras: [{ cardId: 'c6', variant: 'holofoil' }],
      }),
      { '0:0': { card_id: 'c6', variant: 'holofoil', seen_card_id: 'c6' } },
    );
  }
}

function seedCollection(raw: DatabaseSync, version: number): void {
  const own = (cardId: string, variant: string, copies: number, spares: boolean) =>
    insert(raw, 'collection', {
      card_id: cardId,
      variant,
      ...(version < COPY_COUNTS_DROPPED ? { quantity_owned: copies } : {}),
      ...(version >= HAS_SPARES ? { has_spares: spares ? 1 : 0 } : {}),
    });
  own('c3', 'holofoil', 7, true);
  own('c4', 'reverseHolofoil', 1, false);
  // At version 6 the spares of c1 and c5 show only as pocket counts, and c1 holofoil only as a
  // pocket the stacking merge will clear. Later apps had already written all of this down.
  own('c1', 'normal', 1, true);
  if (version >= HAS_SPARES) {
    own('c1', 'holofoil', 1, false);
    own('c5', 'normal', 1, true);
  }
}

function seedUserData(raw: DatabaseSync, version: number): void {
  seedCardCatalogue(raw);
  seedCollectionBinders(raw, version);
  if (version >= HAS_TEMPLATES) seedTemplateBinders(raw, version);
  seedCollection(raw, version);

  const manual = raw.prepare('UPDATE cards SET manual_variants = ? WHERE id = ?');
  manual.run(JSON.stringify(['reverseHolofoil']), 'c4');
  // Neither owned nor placed: the manual variant is the only trace of this card.
  manual.run(JSON.stringify(['holofoil']), 'c7');
  if (version >= HAS_STEP7_SORTS) {
    const colour = raw.prepare('UPDATE cards SET colour_override = ? WHERE id = ?');
    colour.run('red', 'c1');
    colour.run('blue', 'c6');
  }
  setSettingRaw(raw, 'displayCurrency', 'EUR');
  setSettingRaw(raw, 'placeMarksOwned', 'false');
  setSettingRaw(raw, 'showVariantBadges', 'true');
}

function rows(raw: DatabaseSync, sql: string): RawRow[] {
  return raw
    .prepare(sql)
    .all()
    .map((row) => ({ ...(row as RawRow) }));
}

/** Everything the user made, as full rows in a stable order. */
function userData(raw: DatabaseSync) {
  const hasColour = rows(raw, 'PRAGMA table_info(cards)').some((c) => c.name === 'colour_override');
  const userKeys: readonly string[] = USER_SETTING_KEYS;
  return {
    binders: rows(raw, 'SELECT * FROM binders ORDER BY id'),
    pages: rows(raw, 'SELECT * FROM pages ORDER BY id'),
    slots: rows(raw, 'SELECT * FROM slots ORDER BY id'),
    collection: rows(raw, 'SELECT * FROM collection ORDER BY card_id, variant'),
    manualVariants: rows(
      raw,
      "SELECT id, manual_variants FROM cards WHERE manual_variants != '[]' ORDER BY id",
    ),
    colourOverrides: hasColour
      ? rows(
          raw,
          'SELECT id, colour_override FROM cards WHERE colour_override IS NOT NULL ORDER BY id',
        )
      : [],
    // Sync bookkeeping keys are not the user's and do not travel in a backup.
    settings: rows(raw, 'SELECT key, value FROM app_settings ORDER BY key').filter((row) =>
      userKeys.includes(String(row.key)),
    ),
  };
}

/**
 * Compares the JSON columns by meaning, not text. Restore rewrites them from parsed values, so
 * key order can change, and an old artist scope gains the `extras: []` the app reads it as having.
 */
function asTheAppReadsIt(data: ReturnType<typeof userData>) {
  const json = (value: RawRow[string]) => (value === null ? null : JSON.parse(String(value)));
  return {
    ...data,
    binders: data.binders.map((binder) => ({
      ...binder,
      template_scope:
        binder.template_scope === null ? null : parseTemplateScope(binder.template_scope),
      visual_theme: json(binder.visual_theme),
      group_order: json(binder.group_order),
    })),
  };
}

/** The seeded rows as the update is meant to leave them. */
function expectedAfterUpdate(seeded: ReturnType<typeof userData>, version: number) {
  const withoutCounts = ({ quantity, quantity_owned, ...row }: RawRow): RawRow => row;
  const merged = version < HAS_SPARES ? ['b-stack-p1-s0'] : [];
  const owned = (card_id: string, variant: string, has_spares: number) => ({
    card_id,
    variant,
    has_spares,
  });
  return {
    binders: seeded.binders.map((binder) =>
      binder.sort_strategy === 'colour' ? { ...binder, sort_strategy: 'energy-type' } : binder,
    ),
    pages: seeded.pages,
    slots: seeded.slots
      .map(withoutCounts)
      .map((slot) =>
        merged.includes(String(slot.id))
          ? { ...slot, card_id: null, variant: null, condition: null }
          : slot,
      ),
    // The same owned prints and spares whichever version the user came from.
    collection: [
      owned('c1', 'holofoil', 0),
      owned('c1', 'normal', 1),
      owned('c3', 'holofoil', 1),
      owned('c4', 'reverseHolofoil', 0),
      owned('c5', 'normal', 1),
    ],
    manualVariants: seeded.manualVariants,
    colourOverrides: seeded.colourOverrides,
    settings: seeded.settings,
  };
}

/** Columns a migration adds are not seeded, so only the seeded ones are compared. */
function onlyColumnsOf(actual: RawRow[], expected: RawRow[]): RawRow[] {
  return actual.map((row, index) =>
    Object.fromEntries(Object.keys(expected[index] ?? row).map((key) => [key, row[key]])),
  );
}

function readerFor(t: TestDb): RawReader {
  return {
    getAllSync: <T,>(sql: string, params: string[]) =>
      t.raw
        .prepare(sql)
        .all(...params)
        .map((row) => ({ ...(row as object) }) as T),
  };
}

/** Backs up the old database as the app does before updating, and restores it on a new one. */
function restoreOntoCurrent(old: TestDb, target: TestDb, version: number): void {
  const backup = buildBackup(readRawExport(readerFor(old)), {
    schemaVersion: version,
    reason: 'pre-update',
    now: new Date('2026-12-29T00:00:00.000Z'),
    appVersion: '1.0.0',
  });
  const parsed = parseBackup(JSON.stringify(backup));
  if (!parsed.ok) throw new Error(`backup rejected: ${parsed.reason}`);

  seedCardCatalogue(target.raw);
  const { restore, missing } = partitionForCatalogue(parsed.restore, new Set(CARD_IDS));
  expect(missing.cardCount).toBe(0);
  target.db.transaction((tx) => applyRestoreWrites(tx, restore));
}

describe.each(OLD_VERSIONS)('updating from schema version %i', (version) => {
  const open: TestDb[] = [];
  function openAt(upTo?: number): TestDb {
    const t = openTestDb({ upTo });
    open.push(t);
    return t;
  }
  afterEach(() => {
    for (const t of open.splice(0)) t.close();
  });

  it('keeps every card, pocket, owned print and setting when migrated in place', () => {
    const device = openAt(version);
    seedUserData(device.raw, version);
    const expected = expectedAfterUpdate(userData(device.raw), version);

    device.migrateToLatest();

    const after = userData(device.raw);
    expect({
      ...after,
      binders: onlyColumnsOf(after.binders, expected.binders),
      slots: onlyColumnsOf(after.slots, expected.slots),
    }).toEqual(expected);
    expect(rows(device.raw, 'PRAGMA foreign_key_check')).toEqual([]);
  });

  it('gives the same data when the old backup is restored instead', () => {
    const device = openAt(version);
    const oldDevice = openAt(version);
    const newDevice = openAt();
    seedUserData(device.raw, version);
    seedUserData(oldDevice.raw, version);

    device.migrateToLatest();
    restoreOntoCurrent(oldDevice, newDevice, version);

    expect(asTheAppReadsIt(userData(newDevice.raw))).toEqual(
      asTheAppReadsIt(userData(device.raw)),
    );
  });
});
