import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { BackupData, RawRow } from '../format';
import { upgradeToSpares } from '../sparesUpgrade';

/**
 * Edge fixtures for "migration 0006 and UPGRADES[6] give the same result"
 * (the spec's builder constraint), beyond sparesMigration.test.ts:
 * a merged-away pocket holding several copies, the same card in several
 * stacking binders, copies of the keeper, and a null-variant pocket first.
 */

const DRIZZLE_DIR = join(__dirname, '..', '..', '..', '..', 'drizzle');

function runMigration(db: DatabaseSync, prefix: string): void {
  const name = readdirSync(DRIZZLE_DIR).find((file) => file.startsWith(prefix) && file.endsWith('.sql'));
  if (!name) throw new Error(`No migration ${prefix}`);
  for (const statement of readFileSync(join(DRIZZLE_DIR, name), 'utf8').split('--> statement-breakpoint')) {
    if (statement.trim()) db.exec(statement);
  }
}

function insertRows(db: DatabaseSync, table: string, rows: RawRow[]): void {
  for (const row of rows) {
    const columns = Object.keys(row);
    db.prepare(`INSERT INTO \`${table}\` (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).run(
      ...columns.map((column) => row[column]),
    );
  }
}

function selectAll(db: DatabaseSync, table: string): RawRow[] {
  return db
    .prepare(`SELECT * FROM \`${table}\``)
    .all()
    .map((row) => ({ ...(row as RawRow) }));
}

const BINDER = {
  layout: '3x3',
  sort_strategy: 'custom',
  visual_theme: null,
  created_at: 1_700_000_000_000,
  updated_at: 1_700_000_000_000,
};

const s = (id: string, page: string, index: number, card: string | null, variant: string | null, quantity = 1): RawRow => ({
  id,
  page_id: page,
  slot_index: index,
  card_id: card,
  variant,
  quantity,
  condition: null,
});

function fixture(): BackupData {
  return {
    binders: [
      { id: 'b1', name: 'One', variant_stacking: 1, ...BINDER },
      { id: 'b2', name: 'Two', variant_stacking: 1, ...BINDER },
      { id: 'b3', name: 'Three', variant_stacking: 0, ...BINDER },
    ],
    pages: [
      { id: 'b1p0', binder_id: 'b1', page_index: 0 },
      { id: 'b1p1', binder_id: 'b1', page_index: 1 },
      { id: 'b2p0', binder_id: 'b2', page_index: 0 },
      { id: 'b3p0', binder_id: 'b3', page_index: 0 },
    ],
    slots: [
      // b1: null-variant c1 first, then normal keeper, a copy, and a merged RH with 4 copies.
      s('a', 'b1p0', 0, 'c1', null, 2),
      s('b', 'b1p0', 1, 'c1', 'normal'),
      s('c', 'b1p1', 0, 'c1', 'normal', 3),
      s('d', 'b1p1', 1, 'c1', 'reverseHolofoil', 4),
      s('e', 'b1p0', 2, 'c2', 'holofoil'),
      s('f', 'b1p1', 2, 'c2', 'holofoil'),
      // b2: the same card, keeper RH this time; normal is merged away.
      s('g', 'b2p0', 0, 'c1', 'reverseHolofoil'),
      s('h', 'b2p0', 1, 'c1', 'normal'),
      s('i', 'b2p0', 2, 'c3', 'holofoil'),
      s('j', 'b2p0', 3, 'c3', 'reverseHolofoil', 2),
      // b3: stacking off, nothing merges.
      s('k', 'b3p0', 0, 'c3', 'normal'),
      s('l', 'b3p0', 1, 'c3', 'holofoil'),
      s('m', 'b3p0', 2, null, null, 0),
    ],
    collection: [
      { card_id: 'c2', variant: 'holofoil', quantity_owned: 1 },
      { card_id: 'c3', variant: 'normal', quantity_owned: 0 },
    ],
    manualVariants: [],
    colourOverrides: [],
    settings: {},
  };
}

const byId = (a: RawRow, b: RawRow) => String(a.id).localeCompare(String(b.id));
const byKey = (a: RawRow, b: RawRow) =>
  `${a.card_id}\u0000${a.variant}`.localeCompare(`${b.card_id}\u0000${b.variant}`);

function migrate(data: BackupData) {
  const db = new DatabaseSync(':memory:');
  for (const prefix of ['0000', '0001', '0002', '0003', '0004', '0005']) runMigration(db, prefix);
  insertRows(db, 'sets', [{ id: 'set1', name: 'S', series: 'S', printed_total: 3, total: 3, release_date: '' }]);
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
  insertRows(db, 'binders', data.binders);
  insertRows(db, 'pages', data.pages);
  insertRows(db, 'slots', data.slots);
  insertRows(db, 'collection', data.collection);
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
    slots: selectAll(db, 'slots').sort(byId),
    collection: selectAll(db, 'collection').sort(byKey),
  };
  db.close();
  return { snapshot, migrated };
}

describe('migration 0006 vs upgradeToSpares on edge fixtures', () => {
  const { snapshot, migrated } = migrate(fixture());
  const upgraded = upgradeToSpares(snapshot);

  it('produces the same slots', () => {
    expect(migrated.slots).toEqual([...upgraded.slots].sort(byId));
  });

  it('produces the same collection', () => {
    expect(migrated.collection).toEqual([...upgraded.collection].sort(byKey));
  });

  it('clears exactly the other-variant pockets, per binder', () => {
    const cleared = migrated.slots.filter((slot) => slot.card_id === null).map((slot) => slot.id);
    expect(cleared).toEqual(['d', 'h', 'j', 'm']);
  });

  it('keeps spares on a merged-away variant that had copies, and owns every merged one', () => {
    const rows = migrated.collection.map((r) => `${r.card_id}:${r.variant}:${r.has_spares}`);
    expect(rows).toEqual([
      'c1:normal:1',
      'c1:reverseHolofoil:1',
      'c2:holofoil:0',
      'c3:normal:0',
      'c3:reverseHolofoil:1',
    ]);
  });
});
