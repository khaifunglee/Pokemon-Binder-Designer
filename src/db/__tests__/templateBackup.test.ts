import { buildBackup } from '../../lib/backup/build';
import { CURRENT_SCHEMA_VERSION } from '../../lib/backup/format';
import { partitionForCatalogue } from '../../lib/backup/missing';
import { parseBackup } from '../../lib/backup/validate';
import { readRawExport, type RawReader } from '../rawExport';
import { applyRestoreWrites } from '../restoreWrites';
import {
  acknowledgePending,
  clearCatalogueCache,
  createTemplateBinder,
  getTemplateState,
  setChaseCard,
} from '../templateService';
import {
  binderPockets,
  openTestDb,
  own,
  seedCatalogue,
  type SeedCatalogueCard,
  type TestDb,
} from './helpers/nodeSqliteDb';

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `uuid-${++n}` };
});

const SETS = [{ id: 's1', releaseDate: '2026-01-01' }];
const CARDS: SeedCatalogueCard[] = [
  { id: 's1-001', setId: 's1', number: '001', name: 'Bulbasaur', dexIds: [1], illustrator: 'Ken Sugimori', variants: ['normal', 'holofoil'] },
  { id: 's1-002', setId: 's1', number: '002', name: 'Bulbasaur', dexIds: [1], illustrator: 'Atsuko Nishida', variants: ['normal'] },
  { id: 's1-003', setId: 's1', number: '003', name: 'Ivysaur', dexIds: [2], illustrator: 'Ken Sugimori', variants: ['normal'] },
];

function readerFor(t: TestDb): RawReader {
  return {
    getAllSync: <T,>(sql: string, params: string[]) =>
      t.raw
        .prepare(sql)
        .all(...params)
        .map((row) => ({ ...(row as object) }) as T),
  };
}

let source: TestDb;
let target: TestDb;
beforeEach(() => {
  clearCatalogueCache();
  source = openTestDb();
  target = openTestDb();
});
afterEach(() => {
  source.close();
  target.close();
});

describe('template binder backup round trip', () => {
  it('exports every scope type through the real export, validates and restores it', async () => {
    seedCatalogue(source.raw, SETS, CARDS);
    const setId = await createTemplateBinder(source.db, {
      name: 'Master',
      layout: '3x3',
      scope: { type: 'set', setId: 's1', mode: 'master' },
    });
    const dexId = await createTemplateBinder(source.db, {
      name: 'Dex',
      layout: '2x2',
      scope: { type: 'pokedex', from: 1, to: 2 },
    });
    const artistId = await createTemplateBinder(source.db, {
      name: 'Ken',
      layout: '4x4',
      scope: { type: 'artist', artist: 'Ken Sugimori', extras: [] },
    });
    own(source.raw, 's1-001', 'normal');
    own(source.raw, 's1-002', 'normal');
    // Gives the dex pocket a chase card and every binder a seen card, so all template columns travel.
    await setChaseCard(source.db, binderPockets(source.raw, dexId)[0].id, 's1-002');
    for (const id of [setId, dexId, artistId]) await acknowledgePending(source.db, id);

    const backup = buildBackup(readRawExport(readerFor(source)), {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      reason: 'manual',
      now: new Date('2026-12-13T00:00:00.000Z'),
      appVersion: '1.0.0',
    });
    const parsed = parseBackup(JSON.stringify(backup));
    if (!parsed.ok) throw new Error(`backup rejected: ${parsed.reason}`);

    const scopes = new Map(parsed.restore.binders.map((b) => [b.id, b.templateScope]));
    expect(scopes.get(setId)).toEqual({ type: 'set', setId: 's1', mode: 'master' });
    expect(scopes.get(dexId)).toEqual({ type: 'pokedex', from: 1, to: 2 });
    expect(scopes.get(artistId)).toEqual({ type: 'artist', artist: 'Ken Sugimori', extras: [] });

    const known = new Set(CARDS.map((card) => card.id));
    const { restore, missing } = partitionForCatalogue(parsed.restore, known);
    expect(missing.cardCount).toBe(0);

    seedCatalogue(target.raw, SETS, CARDS);
    target.db.transaction((tx) => applyRestoreWrites(tx, restore));
    for (const id of [setId, dexId, artistId]) {
      const before = await getTemplateState(source.db, id);
      const after = await getTemplateState(target.db, id);
      expect(after.binder.templateScope).toEqual(before.binder.templateScope);
      expect(after.pockets).toEqual(before.pockets);
      expect(after.pending).toEqual([]);
    }
    const restoredDex = await getTemplateState(target.db, dexId);
    expect(restoredDex.pockets[0]).toMatchObject({ chaseCardId: 's1-002', seenCardId: 's1-002' });
  });
});

function backupOf(t: TestDb, schemaVersion = CURRENT_SCHEMA_VERSION) {
  return buildBackup(readRawExport(readerFor(t)), {
    schemaVersion,
    reason: 'manual',
    now: new Date('2026-12-19T00:00:00.000Z'),
    appVersion: '1.0.0',
  });
}

describe('flexible template backups', () => {
  it('a pokemon master template with extras round-trips', async () => {
    seedCatalogue(source.raw, SETS, CARDS);
    const binderId = await createTemplateBinder(source.db, {
      name: 'Bulbasaur',
      layout: '3x3',
      scope: {
        type: 'pokemon',
        dex: 1,
        mode: 'master',
        extras: [
          { cardId: 's1-003', variant: 'normal' },
          { cardId: 's1-002', variant: 'normal' },
        ],
      },
    });
    own(source.raw, 's1-001', 'normal');
    own(source.raw, 's1-003', 'normal');
    await acknowledgePending(source.db, binderId);

    const parsed = parseBackup(JSON.stringify(backupOf(source)));
    if (!parsed.ok) throw new Error(`backup rejected: ${parsed.reason}`);
    const { restore } = partitionForCatalogue(parsed.restore, new Set(CARDS.map((c) => c.id)));
    seedCatalogue(target.raw, SETS, CARDS);
    target.db.transaction((tx) => applyRestoreWrites(tx, restore));

    const before = await getTemplateState(source.db, binderId);
    const after = await getTemplateState(target.db, binderId);
    expect(after.binder.templateScope).toEqual(before.binder.templateScope);
    expect(after.pockets).toEqual(before.pockets);
    expect(after.pockets.some((pocket) => pocket.seenCardId != null)).toBe(true);
  });

  it('an old backup with an artist template restores and opens', async () => {
    seedCatalogue(source.raw, SETS, CARDS);
    const binderId = await createTemplateBinder(source.db, {
      name: 'Ken',
      layout: '3x3',
      scope: { type: 'artist', artist: 'Ken Sugimori', extras: [] },
    });
    // What a v11 app wrote: no extras key in the scope.
    source.raw
      .prepare('UPDATE binders SET template_scope = ? WHERE id = ?')
      .run(JSON.stringify({ type: 'artist', artist: 'Ken Sugimori' }), binderId);

    const parsed = parseBackup(JSON.stringify(backupOf(source, 11)));
    if (!parsed.ok) throw new Error(`backup rejected: ${parsed.reason}`);
    seedCatalogue(target.raw, SETS, CARDS);
    target.db.transaction((tx) => applyRestoreWrites(tx, parsed.restore));

    const state = await getTemplateState(target.db, binderId);
    expect(state.binder.templateScope).toEqual({
      type: 'artist',
      artist: 'Ken Sugimori',
      extras: [],
    });
    expect(state.pockets.length).toBeGreaterThan(0);
  });

  it('an extra whose card is missing on this device restores without error', async () => {
    seedCatalogue(source.raw, SETS, CARDS);
    const binderId = await createTemplateBinder(source.db, {
      name: 'Bulbasaur',
      layout: '3x3',
      scope: {
        type: 'pokemon',
        dex: 1,
        mode: 'master',
        extras: [{ cardId: 's1-003', variant: 'normal' }],
      },
    });
    own(source.raw, 's1-003', 'normal');
    await acknowledgePending(source.db, binderId);
    const extraPocketBefore = binderPockets(source.raw, binderId).find(
      (pocket) => pocket.card_id === 's1-003',
    );
    expect(extraPocketBefore).toBeDefined();

    const parsed = parseBackup(JSON.stringify(backupOf(source)));
    if (!parsed.ok) throw new Error(`backup rejected: ${parsed.reason}`);
    const present = CARDS.filter((card) => card.id !== 's1-003');
    const { restore, missing } = partitionForCatalogue(
      parsed.restore,
      new Set(present.map((card) => card.id)),
    );
    expect(missing.cardCount).toBeGreaterThan(0);
    seedCatalogue(target.raw, SETS, present);
    target.db.transaction((tx) => applyRestoreWrites(tx, restore));

    const state = await getTemplateState(target.db, binderId);
    expect(state.binder.templateScope).toMatchObject({
      extras: [{ cardId: 's1-003', variant: 'normal' }],
    });
    expect(binderPockets(target.raw, binderId).some((pocket) => pocket.card_id === 's1-003')).toBe(
      false,
    );
  });
});
