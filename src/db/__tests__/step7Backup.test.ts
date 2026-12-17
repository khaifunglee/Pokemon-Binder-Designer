import { eq, sql } from 'drizzle-orm';

import { buildBackup } from '../../lib/backup/build';
import { CURRENT_SCHEMA_VERSION } from '../../lib/backup/format';
import { partitionForCatalogue } from '../../lib/backup/missing';
import { parseBackup, type RestoreData } from '../../lib/backup/validate';
import { readRawExport, type RawReader } from '../rawExport';
import { binders, cards, collection, pages, slots } from '../schema';
import { openTestDb, own, seedBinder, seedCards, type TestDb } from './helpers/nodeSqliteDb';

function readerFor(t: TestDb): RawReader {
  return {
    getAllSync: <T,>(query: string, params: string[]) =>
      t.raw
        .prepare(query)
        .all(...params)
        .map((row) => ({ ...(row as object) }) as T),
  };
}

const NOW = new Date('2026-12-17T00:00:00.000Z');
const GROUP_ORDER = { 'colour-gradient': ['pink', 'red'] };

let source: TestDb;
let target: TestDb;
beforeEach(() => {
  source = openTestDb();
  target = openTestDb();
});
afterEach(() => {
  source.close();
  target.close();
});

function exportAndParse(t: TestDb): RestoreData {
  const backup = buildBackup(readRawExport(readerFor(t)), {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    reason: 'manual',
    now: NOW,
    appVersion: '1.0.0',
  });
  const parsed = parseBackup(JSON.stringify(backup));
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.restore;
}

/** The writes restoreBackup makes for step 7 data, against a test database. */
function applyRestore(t: TestDb, data: RestoreData): void {
  t.db.transaction((tx) => {
    tx.delete(slots).run();
    tx.delete(pages).run();
    tx.delete(binders).run();
    tx.delete(collection).run();
    tx.update(cards).set({ colourOverride: null }).where(sql`${cards.colourOverride} IS NOT NULL`).run();
    for (const row of data.binders) tx.insert(binders).values(row).run();
    for (const row of data.pages) tx.insert(pages).values(row).run();
    for (const row of data.slots) tx.insert(slots).values(row).run();
    for (const row of data.collection) tx.insert(collection).values(row).run();
    for (const { cardId, group } of data.colourOverrides) {
      tx.update(cards).set({ colourOverride: group }).where(eq(cards.id, cardId)).run();
    }
  });
}

function overrideOf(t: TestDb, cardId: string): string | null {
  const row = t.raw.prepare('SELECT colour_override AS value FROM cards WHERE id = ?').get(cardId) as
    | { value: string | null }
    | undefined;
  return row?.value ?? null;
}

describe('step 7 backup round trip', () => {
  it('restores colour overrides and group order, and clears overrides the file lacks', () => {
    seedCards(source.raw, [
      { id: 'c1', variants: ['normal'] },
      { id: 'c2', variants: ['normal'] },
    ]);
    seedBinder(source.raw, 'b1', 1, false);
    own(source.raw, 'c1', 'normal');
    source.raw.prepare("UPDATE cards SET colour_override = 'grey' WHERE id = 'c1'").run();
    source.raw
      .prepare('UPDATE binders SET group_order = ?, sort_strategy = ? WHERE id = ?')
      .run(JSON.stringify(GROUP_ORDER), 'colour-gradient', 'b1');

    seedCards(target.raw, [
      { id: 'c1', variants: ['normal'] },
      { id: 'c2', variants: ['normal'] },
    ]);
    target.raw.prepare("UPDATE cards SET colour_override = 'blue' WHERE id = 'c2'").run();

    applyRestore(target, exportAndParse(source));

    expect(overrideOf(target, 'c1')).toBe('grey');
    expect(overrideOf(target, 'c2')).toBeNull();
    const restored = target.raw.prepare('SELECT group_order FROM binders WHERE id = ?').get('b1') as {
      group_order: string;
    };
    expect(JSON.parse(restored.group_order)).toEqual(GROUP_ORDER);
  });

  it('exports an override for a card that is in no binder or collection, with its set', () => {
    seedCards(source.raw, [{ id: 'c1', variants: ['normal'] }]);
    source.raw.prepare("UPDATE cards SET colour_override = 'pink' WHERE id = 'c1'").run();
    const raw = readRawExport(readerFor(source));
    expect(raw.colourOverrides).toEqual([{ card_id: 'c1', colour_override: 'pink' }]);
    expect(raw.cardSets.map((row) => row.card_id)).toEqual(['c1']);
  });

  it('exports no overrides from a v9-shaped database without the column', () => {
    seedCards(source.raw, [{ id: 'c1', variants: ['normal'] }]);
    source.raw.exec('ALTER TABLE cards DROP COLUMN colour_override');
    expect(readRawExport(readerFor(source)).colourOverrides).toEqual([]);
  });

  it('drops overrides for cards missing from the catalogue', () => {
    seedCards(source.raw, [
      { id: 'c1', variants: ['normal'] },
      { id: 'c2', variants: ['normal'] },
    ]);
    source.raw.prepare("UPDATE cards SET colour_override = 'grey'").run();
    const { restore, missing } = partitionForCatalogue(exportAndParse(source), new Set(['c1']));
    expect(restore.colourOverrides).toEqual([{ cardId: 'c1', group: 'grey' }]);
    expect(missing.cardCount).toBe(1);
  });
});
