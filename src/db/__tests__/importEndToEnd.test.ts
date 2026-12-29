import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseImportCsv } from '../../lib/import/formats';
import type { CardRef, SetRef } from '../../lib/import/resolve';
import { deleteBinder } from '../binders';
import { applyImport, resolveImport } from '../importService';
import {
  binderPockets,
  collectionRows,
  fillSlot,
  openTestDb,
  own,
  seedBinder,
  seedCatalogue,
  type TestDb,
} from './helpers/nodeSqliteDb';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `uuid-${++n}` };
});
// importService pulls in expo-file-system, which needs a native module.
jest.mock('expo-file-system/legacy', () => ({}));

const fixture = (name: string) =>
  readFileSync(join(__dirname, '../../lib/import/__fixtures__', name), 'utf8');

const snapshot = JSON.parse(fixture('catalogue-snapshot.json')) as {
  sets: SetRef[];
  cards: Record<string, CardRef[]>;
};

let t: TestDb;
beforeEach(() => {
  t = openTestDb();
  seedCatalogue(
    t.raw,
    snapshot.sets.map((set) => ({ ...set, releaseDate: '2026-01-01' })),
    Object.entries(snapshot.cards).flatMap(([setId, cards]) => cards.map((card) => ({ ...card, setId }))),
  );
});
afterEach(() => t.close());

async function importFile(text: string) {
  const parsed = parseImportCsv(text);
  const resolution = await resolveImport(t.db, parsed.rows);
  return { parsed, ...resolution };
}

const printKey = (cardId: string | null, variant: string | null) => `${cardId}::${variant}`;

const dump = (table: 'binders' | 'pages' | 'slots' | 'collection') =>
  t.raw
    .prepare(`SELECT * FROM ${table} ORDER BY ${table === 'collection' ? 'card_id, variant' : 'id'}`)
    .all()
    .map((row) => ({ ...(row as Record<string, unknown>) }));

describe('no row disappears between the file and the database', () => {
  // The snapshot has no cards for some sets, so those rows are expected as problems.
  it.each([
    { file: 'tcgplayer.csv', rows: 19, matched: 16, problems: 0, skipped: 3 },
    { file: 'tcgplayer-legacy-reconstructed.csv', rows: 4, matched: 2, problems: 2, skipped: 0 },
    { file: 'pkmnbindr.csv', rows: 22, matched: 20, problems: 1, skipped: 1 },
    { file: 'collectr-reconstructed.csv', rows: 5, matched: 1, problems: 2, skipped: 2 },
  ])('$file: every data row is matched, a problem or skipped, and matches are stored', async (expected) => {
    const text = fixture(expected.file);
    // Counted here, not by the app's parser; no sample file has a line break inside a field.
    const dataRows = text.split(/\r\n|\r|\n/).filter((line) => line.trim() !== '').length - 1;
    seedBinder(t.raw, 'b1', 1, false);

    const { parsed, matched, problems } = await importFile(text);
    applyImport(t.db, 'b1', matched);

    expect({
      rows: dataRows,
      matched: matched.length,
      problems: problems.length,
      skipped: parsed.skipped.length,
    }).toEqual({
      rows: expected.rows,
      matched: expected.matched,
      problems: expected.problems,
      skipped: expected.skipped,
    });
    // Each line exactly once: a total alone would hide one row lost and another counted twice.
    const lines = [
      ...matched.map((m) => m.row.line),
      ...problems.map((p) => p.line),
      ...parsed.skipped.map((s) => s.line),
    ].sort((a, b) => a - b);
    expect(lines).toEqual(Array.from({ length: dataRows }, (_, i) => i + 2));

    const prints = [...new Set(matched.map((m) => printKey(m.cardId, m.variant)))].sort();
    expect(collectionRows(t.raw).map((r) => printKey(r.card_id, r.variant)).sort()).toEqual(prints);
    const placed = binderPockets(t.raw, 'b1')
      .filter((p) => p.card_id !== null)
      .map((p) => printKey(p.card_id, p.variant))
      .sort();
    expect(placed).toEqual(prints);
  });
});

describe('importing the same file twice', () => {
  it.each([false, true])('changes no slot, page or owned row the second time (stacking %s)', async (stacking) => {
    seedBinder(t.raw, 'b1', 1, stacking);
    const { matched } = await importFile(fixture('pkmnbindr.csv'));
    const first = applyImport(t.db, 'b1', matched);
    const afterFirst = { slots: dump('slots'), pages: dump('pages'), collection: dump('collection') };
    // Guards against a first import that did nothing, which would make the comparison empty.
    expect(first.pagesAdded).toBeGreaterThan(0);

    const again = await importFile(fixture('pkmnbindr.csv'));
    const second = applyImport(t.db, 'b1', again.matched);

    expect(second).toMatchObject({ pocketsFilled: 0, pagesAdded: 0 });
    expect({ slots: dump('slots'), pages: dump('pages'), collection: dump('collection') }).toEqual(afterFirst);
  });
});

describe('an import never removes anything', () => {
  it.each([false, true])('keeps placed cards, ownership, spares and other binders (stacking %s)', async (stacking) => {
    seedBinder(t.raw, 'b1', 2, stacking);
    seedBinder(t.raw, 'b2', 1, false);
    // In the file.
    fillSlot(t.raw, 'b1-p0-s0', 'base1-1', 'holofoil');
    // Not in the file, placed past a gap.
    fillSlot(t.raw, 'b1-p0-s4', 'base1-2', 'holofoil');
    fillSlot(t.raw, 'b2-p0-s0', 'me06-017', 'normal');
    t.raw
      .prepare("UPDATE slots SET condition = 'Lightly Played' WHERE id IN ('b1-p0-s0', 'b1-p0-s4', 'b2-p0-s0')")
      .run();
    own(t.raw, 'base1-2', 'holofoil', true); // not in the file
    own(t.raw, 'sv01-023', 'holofoil', true); // file lists one copy
    own(t.raw, 'me06-017', 'normal', false); // file lists two copies
    own(t.raw, 'me06-108', 'holofoil', false); // file lists one copy

    const binderRows = dump('binders');
    const pageRows = dump('pages');
    const slotRows = dump('slots');
    const owned = dump('collection');

    const { matched } = await importFile(fixture('pkmnbindr.csv'));
    applyImport(t.db, 'b1', matched);

    const slotsAfter = dump('slots');
    const keptSlots = slotRows.filter((s) => s.card_id !== null || String(s.id).startsWith('b2-'));
    for (const slot of keptSlots) expect(slotsAfter).toContainEqual(slot);

    const pagesAfter = dump('pages');
    for (const page of pageRows) expect(pagesAfter).toContainEqual(page);

    const ownedAfter = dump('collection');
    for (const row of owned) {
      const gainsSpares = row.card_id === 'me06-017' && row.variant === 'normal';
      expect(ownedAfter).toContainEqual(gainsSpares ? { ...row, has_spares: 1 } : row);
    }

    const [target, other] = dump('binders');
    expect(other).toEqual(binderRows[1]);
    expect(target).toEqual({ ...binderRows[0], updated_at: expect.any(Number) });
    expect(Number(target.updated_at)).toBeGreaterThan(Number(binderRows[0].updated_at));
  });
});

describe('two cards sharing a number and a name in one set', () => {
  it('are reported as ambiguous and neither is matched', async () => {
    seedCatalogue(
      t.raw,
      [{ id: 'twins', name: 'Twin Set', releaseDate: '2026-01-01' }],
      [
        { id: 'twins-7a', setId: 'twins', number: '7', name: 'Pikachu', variants: ['normal'] },
        { id: 'twins-7b', setId: 'twins', number: '007', name: 'Pikachu', variants: ['holofoil'] },
      ],
    );

    const { matched, problems } = await importFile('Name,Set,Card Number\nPikachu,Twin Set,7');

    expect(matched).toEqual([]);
    expect(problems).toEqual([{ line: 2, detail: 'ambiguous match for "Pikachu" in twins' }]);
  });
});

describe('importing into a binder deleted meanwhile', () => {
  it('throws and writes nothing, not even ownership', async () => {
    seedBinder(t.raw, 'b1', 1, false);
    own(t.raw, 'base1-2', 'holofoil');
    const { matched } = await importFile(fixture('pkmnbindr.csv'));
    await deleteBinder(t.db, 'b1');
    const before = dump('collection');

    expect(() => applyImport(t.db, 'b1', matched)).toThrow('binder b1 not found');

    expect(dump('collection')).toEqual(before);
    expect(dump('pages')).toEqual([]);
    expect(dump('slots')).toEqual([]);
  });
});
