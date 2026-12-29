import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';

import { drizzle } from 'drizzle-orm/expo-sqlite/driver';

import type { Db } from '../../client';
import * as schema from '../../schema';

/**
 * Test-only: runs the real drizzle expo-sqlite session on node:sqlite, so the
 * synchronous services (`db.transaction((tx) => ...)`, `.all()`, `.run()`)
 * can be exercised against the real migrations without a device.
 *
 * Limitation: node 22.14's StatementSync has no array-row mode, so raw rows
 * are rebuilt with Object.values. A SELECT returning two columns with the
 * same name (e.g. slots.id and pages.id) would collapse; the services
 * tested here select distinct names only.
 */

const DRIZZLE_DIR = join(__dirname, '..', '..', '..', '..', 'drizzle');

type Param = string | number | bigint | null | Uint8Array;

function toParams(params: unknown[] | undefined): Param[] {
  return (params ?? []).map((value) => {
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (value === undefined) return null;
    return value as Param;
  });
}

function isReader(sql: string): boolean {
  const head = sql.trimStart().slice(0, 6).toLowerCase();
  return head === 'select' || head.startsWith('with') || /\breturning\b/i.test(sql);
}

class ShimStatement {
  constructor(
    private readonly stmt: StatementSync,
    private readonly sql: string,
  ) {}

  executeSync(params?: unknown[]) {
    if (isReader(this.sql)) {
      const rows = this.stmt.all(...toParams(params)) as Record<string, unknown>[];
      return {
        changes: 0,
        lastInsertRowId: 0,
        getAllSync: () => rows.map((row) => ({ ...row })),
        getFirstSync: () => (rows[0] ? { ...rows[0] } : null),
      };
    }
    const { changes, lastInsertRowid } = this.stmt.run(...toParams(params));
    return {
      changes: Number(changes),
      lastInsertRowId: Number(lastInsertRowid),
      getAllSync: () => [],
      getFirstSync: () => null,
    };
  }

  executeForRawResultSync(params?: unknown[]) {
    const rows = this.stmt.all(...toParams(params)) as Record<string, unknown>[];
    return { getAllSync: () => rows.map((row) => Object.values(row)) };
  }
}

class ShimClient {
  constructor(readonly raw: DatabaseSync) {}

  prepareSync(sql: string) {
    return new ShimStatement(this.raw.prepare(sql), sql);
  }
}

function migrationFiles(): string[] {
  return readdirSync(DRIZZLE_DIR)
    .filter((file) => /^\d{4}_.*\.sql$/.test(file))
    .sort();
}

function runMigrations(raw: DatabaseSync, files: string[]): void {
  for (const file of files) {
    const text = readFileSync(join(DRIZZLE_DIR, file), 'utf8');
    for (const statement of text.split('--> statement-breakpoint')) {
      if (statement.trim()) raw.exec(statement);
    }
  }
}

export interface TestDb {
  db: Db;
  raw: DatabaseSync;
  /** Applies the migrations `upTo` left out, as an app update does. */
  migrateToLatest: () => void;
  close: () => void;
}

/** A fresh in-memory database at the current schema, or at schema version `upTo`. */
export function openTestDb({ upTo }: { upTo?: number } = {}): TestDb {
  const files = migrationFiles();
  let applied = upTo ?? files.length;
  if (applied < 0 || applied > files.length) throw new Error(`No schema version ${applied}`);
  const raw = new DatabaseSync(':memory:');
  runMigrations(raw, files.slice(0, applied));
  raw.exec('PRAGMA foreign_keys = ON;');
  // The shim implements exactly the client surface the drizzle session calls.
  const db = drizzle(new ShimClient(raw) as never, { schema }) as unknown as Db;
  const migrateToLatest = () => {
    // Like drizzle's migrator on a device: foreign keys on, all pending files in one transaction.
    raw.exec('BEGIN');
    runMigrations(raw, files.slice(applied));
    raw.exec('COMMIT');
    applied = files.length;
  };
  return { db, raw, migrateToLatest, close: () => raw.close() };
}

export const SLOTS_PER_PAGE_3X3 = 9;

/** Seed helpers write raw SQL so tests don't depend on the code under test. */
export function seedCards(raw: DatabaseSync, cards: { id: string; variants: string[] }[]): void {
  raw
    .prepare(
      'INSERT OR IGNORE INTO sets (id, name, series, printed_total, total, release_date) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run('set1', 'Set', 'Series', 1, 1, '2026-01-01');
  const insert = raw.prepare(
    `INSERT INTO cards (id, name, set_id, number, supertype, types, national_pokedex_numbers, variants)
     VALUES (?, ?, 'set1', ?, 'Pokémon', '[]', '[]', ?)`,
  );
  for (const card of cards) insert.run(card.id, card.id, card.id, JSON.stringify(card.variants));
}

/** A 3x3 binder with `pageCount` pages of empty pockets. Slot ids: `${binderId}-p${page}-s${slot}`. */
export function seedBinder(raw: DatabaseSync, binderId: string, pageCount: number, stacking: boolean): void {
  raw
    .prepare(
      `INSERT INTO binders (id, name, layout, sort_strategy, variant_stacking, created_at, updated_at)
       VALUES (?, ?, '3x3', 'custom', ?, 0, 0)`,
    )
    .run(binderId, binderId, stacking ? 1 : 0);
  const page = raw.prepare('INSERT INTO pages (id, binder_id, page_index) VALUES (?, ?, ?)');
  const slot = raw.prepare('INSERT INTO slots (id, page_id, slot_index) VALUES (?, ?, ?)');
  for (let p = 0; p < pageCount; p++) {
    page.run(`${binderId}-p${p}`, binderId, p);
    for (let s = 0; s < SLOTS_PER_PAGE_3X3; s++) slot.run(`${binderId}-p${p}-s${s}`, `${binderId}-p${p}`, s);
  }
}

export function fillSlot(raw: DatabaseSync, slotId: string, cardId: string | null, variant: string | null): void {
  raw.prepare('UPDATE slots SET card_id = ?, variant = ? WHERE id = ?').run(cardId, variant, slotId);
}

export function own(raw: DatabaseSync, cardId: string, variant: string, spares = false): void {
  raw
    .prepare('INSERT INTO collection (card_id, variant, has_spares) VALUES (?, ?, ?)')
    .run(cardId, variant, spares ? 1 : 0);
}

export function setSettingRaw(raw: DatabaseSync, key: string, value: string): void {
  raw.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)').run(key, value);
}

export function collectionRows(raw: DatabaseSync): { card_id: string; variant: string; has_spares: number }[] {
  return raw
    .prepare('SELECT card_id, variant, has_spares FROM collection ORDER BY card_id, variant')
    .all()
    .map((row) => ({ ...(row as { card_id: string; variant: string; has_spares: number }) }));
}

/** Filled pockets of a binder in page/slot order, as "slotId=card:variant". */
export function binderPockets(raw: DatabaseSync, binderId: string): { id: string; card_id: string | null; variant: string | null }[] {
  return raw
    .prepare(
      `SELECT s.id AS id, s.card_id AS card_id, s.variant AS variant
       FROM slots s JOIN pages p ON p.id = s.page_id
       WHERE p.binder_id = ? ORDER BY p.page_index, s.slot_index`,
    )
    .all(binderId)
    .map((row) => ({ ...(row as { id: string; card_id: string | null; variant: string | null }) }));
}

export interface SeedSet {
  id: string;
  releaseDate: string;
  /** Defaults to the id. */
  name?: string;
  /** Defaults to 1. */
  printedTotal?: number;
  ptcgoCode?: string | null;
}

export interface SeedCatalogueCard {
  id: string;
  setId: string;
  number: string;
  name: string;
  supertype?: string;
  dexIds?: number[];
  illustrator?: string | null;
  variants: string[];
}

/** Sets and cards for template tests; sets are marked ingested so the species cache key moves. */
export function seedCatalogue(raw: DatabaseSync, sets: SeedSet[], cards: SeedCatalogueCard[]): void {
  const insertSet = raw.prepare(
    `INSERT OR IGNORE INTO sets (id, name, series, printed_total, total, release_date, cards_ingested_at, ptcgo_code)
     VALUES (?, ?, 'Series', ?, 1, ?, 1, ?)`,
  );
  for (const set of sets) {
    insertSet.run(set.id, set.name ?? set.id, set.printedTotal ?? 1, set.releaseDate, set.ptcgoCode ?? null);
  }
  const insertCard = raw.prepare(
    `INSERT INTO cards (id, name, set_id, number, supertype, types, national_pokedex_numbers, illustrator, variants)
     VALUES (?, ?, ?, ?, ?, '[]', ?, ?, ?)`,
  );
  for (const card of cards) {
    insertCard.run(
      card.id,
      card.name,
      card.setId,
      card.number,
      card.supertype ?? 'Pokémon',
      JSON.stringify(card.dexIds ?? []),
      card.illustrator ?? null,
      JSON.stringify(card.variants),
    );
  }
}
