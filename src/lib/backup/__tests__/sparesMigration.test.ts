import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { BackupData, RawRow } from '../format';
import { upgradeToSpares } from '../sparesUpgrade';

/**
 * Migration 0006 rewrites the live database in SQL, while restoring a v6 backup
 * goes through upgradeToSpares. Both must land on the same data, so this runs the
 * real migration files against an in-memory SQLite and compares the results.
 * It then runs 0007 to check that dropping the count columns loses nothing else.
 */

const DRIZZLE_DIR = join(__dirname, '..', '..', '..', '..', 'drizzle');

function migrationFile(prefix: string): string {
  const name = readdirSync(DRIZZLE_DIR).find((file) => file.startsWith(prefix) && file.endsWith('.sql'));
  if (!name) throw new Error(`No migration file starting with ${prefix}`);
  return readFileSync(join(DRIZZLE_DIR, name), 'utf8');
}

// Same split drizzle's migrator uses.
function runMigration(db: DatabaseSync, prefix: string): void {
  for (const statement of migrationFile(prefix).split('--> statement-breakpoint')) {
    if (statement.trim()) db.exec(statement);
  }
}

const BINDER_DEFAULTS = {
  layout: '3x3',
  sort_strategy: 'custom',
  visual_theme: null,
  created_at: 1_700_000_000_000,
  updated_at: 1_700_000_000_000,
};

/** Task 1's fixture, plus a stacking binder whose pages are stored out of order. */
function v6Fixture(): BackupData {
  return {
    binders: [
      { id: 'b1', name: 'Ka‮nto', variant_stacking: 1, ...BINDER_DEFAULTS },
      { id: 'b2', name: 'Johto', variant_stacking: 0, ...BINDER_DEFAULTS },
      { id: 'b3', name: 'Hoenn', variant_stacking: 1, ...BINDER_DEFAULTS },
    ],
    pages: [
      { id: 'p1', binder_id: 'b1', page_index: 0 },
      { id: 'p2', binder_id: 'b2', page_index: 0 },
      // Higher page_index inserted first: the keeper must come from page_index, not rowid.
      { id: 'p3-late', binder_id: 'b3', page_index: 1 },
      { id: 'p3-early', binder_id: 'b3', page_index: 0 },
    ],
    slots: [
      { id: 's1', page_id: 'p1', slot_index: 0, card_id: 'c1', variant: 'normal', quantity: 5000, condition: null },
      { id: 's2', page_id: 'p1', slot_index: 1, card_id: 'c1', variant: 'reverseHolofoil', quantity: 1, condition: 'NM' },
      { id: 's3', page_id: 'p1', slot_index: 2, card_id: 'c2', variant: null, quantity: 3, condition: null },
      { id: 's4', page_id: 'p2', slot_index: 0, card_id: 'c1', variant: 'reverseHolofoil', quantity: 2, condition: null },
      { id: 's5', page_id: 'p3-late', slot_index: 0, card_id: 'c2', variant: 'holofoil', quantity: 1, condition: null },
      { id: 's6', page_id: 'p3-early', slot_index: 4, card_id: 'c2', variant: 'normal', quantity: 1, condition: null },
      { id: 's7', page_id: 'p3-early', slot_index: 0, card_id: null, variant: null, quantity: 1, condition: null },
    ],
    collection: [
      { card_id: 'c1', variant: 'normal', quantity_owned: 1 },
      { card_id: 'c3', variant: 'holofoil', quantity_owned: 7 },
    ],
    manualVariants: [],
    colourOverrides: [],
    settings: {},
  };
}

function withoutSlot(data: BackupData, slotId: string): BackupData {
  return { ...data, slots: data.slots.filter((slot) => slot.id !== slotId) };
}

function insertRows(db: DatabaseSync, table: string, rows: RawRow[]): void {
  for (const row of rows) {
    const columns = Object.keys(row);
    const placeholders = columns.map(() => '?').join(', ');
    db.prepare(`INSERT INTO \`${table}\` (${columns.join(', ')}) VALUES (${placeholders})`).run(
      ...columns.map((column) => row[column]),
    );
  }
}

function selectAll(db: DatabaseSync, table: string): RawRow[] {
  // Spread into plain objects so comparisons don't depend on node:sqlite's row prototype.
  return db
    .prepare(`SELECT * FROM \`${table}\``)
    .all()
    .map((row) => ({ ...(row as RawRow) }));
}

function columnNames(db: DatabaseSync, table: string): string[] {
  return db
    .prepare(`PRAGMA table_info(\`${table}\`)`)
    .all()
    .map((row) => String((row as RawRow).name));
}

function withoutKey(row: RawRow, key: string): RawRow {
  const { [key]: _removed, ...rest } = row;
  return rest;
}

const bySlotId = (a: RawRow, b: RawRow) => String(a.id).localeCompare(String(b.id));
const byCollectionKey = (a: RawRow, b: RawRow) =>
  `${a.card_id}\u0000${a.variant}`.localeCompare(`${b.card_id}\u0000${b.variant}`);

function migrateFixture(fixture: BackupData) {
  const db = new DatabaseSync(':memory:');
  for (const prefix of ['0000', '0001', '0002', '0003', '0004', '0005']) runMigration(db, prefix);

  insertRows(db, 'sets', [
    { id: 'set1', name: 'Set', series: 'Series', printed_total: 3, total: 3, release_date: '2026/01/01' },
  ]);
  insertRows(
    db,
    'cards',
    ['c1', 'c2', 'c3'].map((id) => ({
      id,
      name: id,
      set_id: 'set1',
      number: id,
      supertype: 'Pokémon',
      types: '[]',
      national_pokedex_numbers: '[]',
      variants: '["normal"]',
    })),
  );
  insertRows(db, 'binders', fixture.binders);
  insertRows(db, 'pages', fixture.pages);
  insertRows(db, 'slots', fixture.slots);
  insertRows(db, 'collection', fixture.collection);

  const snapshot: BackupData = {
    binders: selectAll(db, 'binders'),
    pages: selectAll(db, 'pages'),
    slots: selectAll(db, 'slots'),
    collection: selectAll(db, 'collection'),
    manualVariants: [],
    colourOverrides: [],
    settings: {},
  };

  runMigration(db, '0006');

  const migrated = {
    slots: selectAll(db, 'slots').sort(bySlotId),
    collection: selectAll(db, 'collection').sort(byCollectionKey),
  };

  runMigration(db, '0007');
  const columnsAfter0007 = {
    slots: columnNames(db, 'slots'),
    collection: columnNames(db, 'collection'),
  };
  const rowsAfter0007 = {
    slots: selectAll(db, 'slots').sort(bySlotId),
    collection: selectAll(db, 'collection').sort(byCollectionKey),
  };
  db.close();
  return { snapshot, migrated, columnsAfter0007, rowsAfter0007 };
}

describe('migration 0006 agrees with upgradeToSpares', () => {
  it.each([
    ['the full fixture', v6Fixture()],
    // Without s4, c1/reverseHolofoil is only owned through the stacking merge.
    ['a merged-away variant with no collection row', withoutSlot(v6Fixture(), 's4')],
  ])('%s', (_label, fixture) => {
    const { snapshot, migrated } = migrateFixture(fixture);
    const expected = upgradeToSpares(snapshot);

    // Binder names are left to the startup repair, so only slots and collection are compared.
    expect(migrated.slots).toEqual([...expected.slots].sort(bySlotId));
    expect(migrated.collection).toEqual([...expected.collection].sort(byCollectionKey));
  });

  it('keeps a filled pocket whose variant is null, with no collection row invented', () => {
    const { migrated } = migrateFixture(v6Fixture());
    expect(migrated.slots.find((slot) => slot.id === 's3')).toMatchObject({
      card_id: 'c2',
      variant: null,
      quantity: 1,
    });
    // s3's three copies have no variant to mark as spares; c2's only row comes from b3's merge.
    expect(migrated.collection.filter((row) => row.card_id === 'c2')).toEqual([
      { card_id: 'c2', variant: 'holofoil', quantity_owned: 1, has_spares: 0 },
    ]);
  });
});

describe('migration 0007 drops the copy count columns', () => {
  it('removes slots.quantity and collection.quantity_owned', () => {
    const { columnsAfter0007 } = migrateFixture(v6Fixture());
    expect(columnsAfter0007.slots).not.toContain('quantity');
    expect(columnsAfter0007.collection).not.toContain('quantity_owned');
    expect(columnsAfter0007.slots).toEqual(['id', 'page_id', 'slot_index', 'card_id', 'variant', 'condition']);
    expect(columnsAfter0007.collection).toEqual(['card_id', 'variant', 'has_spares']);
  });

  it('keeps every other column of every row', () => {
    const { migrated, rowsAfter0007 } = migrateFixture(v6Fixture());
    expect(rowsAfter0007.slots).toEqual(migrated.slots.map((row) => withoutKey(row, 'quantity')));
    expect(rowsAfter0007.collection).toEqual(
      migrated.collection.map((row) => withoutKey(row, 'quantity_owned')),
    );
  });
});
