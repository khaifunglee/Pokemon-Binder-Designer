import { resolveImport } from '../importService';
import { exportBinderEntries, exportCollectionEntries } from '../exportService';
import { clearCatalogueCache, createTemplateBinder } from '../templateService';
import { buildCollectionCsv } from '../../lib/export/collectionCsv';
import { parseImportCsv } from '../../lib/import/formats';
import {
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

let t: TestDb;
beforeEach(() => {
  clearCatalogueCache();
  t = openTestDb();
  seedCatalogue(
    t.raw,
    [
      { id: 'zsv10.5b', name: 'Black Bolt', releaseDate: '2025-07-18', printedTotal: 86 },
      { id: 'swsh9', name: 'Brilliant Stars: Trainer Gallery', releaseDate: '2022-02-25', printedTotal: 172 },
      { id: 'np', name: 'Nintendo Promos', releaseDate: '2003-01-01', printedTotal: 0 },
    ],
    [
      { id: 'zsv10.5b-105', setId: 'zsv10.5b', number: '105', name: 'Seismitoad', variants: ['normal', 'reverseHolofoil'] },
      { id: 'zsv10.5b-1', setId: 'zsv10.5b', number: '001', name: 'Mr. Mime, "the" mime', variants: ['holofoil'] },
      { id: 'swsh9-TG12', setId: 'swsh9', number: 'TG12', name: 'Mew', variants: ['normal'] },
      { id: 'np-7', setId: 'np', number: '7', name: 'Pikachu', variants: ['1stEditionHolofoil'] },
    ],
  );
  t.raw.prepare("UPDATE cards SET rarity = 'Rare, Holo' WHERE id = 'zsv10.5b-1'").run();
});
afterEach(() => t.close());

const byVariant = (a: (string | number)[], b: (string | number)[]) => String(a[0]).localeCompare(String(b[0]));

async function roundTrip(entries: Awaited<ReturnType<typeof exportCollectionEntries>>) {
  const parsed = parseImportCsv(buildCollectionCsv(entries));
  expect(parsed.format).toBe('tcgplayer');
  expect(parsed.skipped).toEqual([]);
  return resolveImport(t.db, parsed.rows);
}

describe('CSV export round trip', () => {
  it('re-imports the whole collection with every row matched and no problems', async () => {
    own(t.raw, 'zsv10.5b-105', 'normal', true);
    own(t.raw, 'zsv10.5b-105', 'reverseHolofoil');
    own(t.raw, 'zsv10.5b-1', 'holofoil');
    own(t.raw, 'swsh9-TG12', 'normal');
    own(t.raw, 'np-7', '1stEditionHolofoil');

    const entries = await exportCollectionEntries(t.db);
    expect(entries).toHaveLength(5);
    expect(entries.find((e) => e.cardName === 'Seismitoad' && e.variant === 'normal')?.quantity).toBe(2);

    const resolution = await roundTrip(entries);

    expect(resolution.problems).toEqual([]);
    expect(resolution.matched).toHaveLength(5);
    const got = resolution.matched.map((m) => `${m.cardId}::${m.variant}`).sort();
    expect(got).toEqual(entries.map((e) => `${cardIdOf(e.cardName)}::${e.variant}`).sort());
    expect(resolution.matched.every((m) => m.variantWarning === null)).toBe(true);
  });

  it('exports a collection binder, counting pockets as quantity', async () => {
    seedBinder(t.raw, 'b1', 1, false);
    fillSlot(t.raw, 'b1-p0-s0', 'zsv10.5b-105', 'normal');
    fillSlot(t.raw, 'b1-p0-s1', 'zsv10.5b-105', 'normal');
    fillSlot(t.raw, 'b1-p0-s2', 'swsh9-TG12', 'normal');

    const entries = await exportBinderEntries(t.db, 'b1');
    expect(entries.map((e) => [e.cardName, e.quantity])).toEqual([
      ['Seismitoad', 2],
      ['Mew', 1],
    ]);
    const resolution = await roundTrip(entries);
    expect(resolution.problems).toEqual([]);
    expect(resolution.matched).toHaveLength(2);
  });

  it('exports stacked variants of a stacking binder, and nothing extra when stacking is off', async () => {
    own(t.raw, 'zsv10.5b-105', 'normal');
    own(t.raw, 'zsv10.5b-105', 'reverseHolofoil');
    seedBinder(t.raw, 'stacked', 1, true);
    fillSlot(t.raw, 'stacked-p0-s0', 'zsv10.5b-105', 'normal');
    seedBinder(t.raw, 'plain', 1, false);
    fillSlot(t.raw, 'plain-p0-s0', 'zsv10.5b-105', 'normal');

    const stacked = await exportBinderEntries(t.db, 'stacked');
    expect(stacked.map((e) => [e.variant, e.quantity]).sort(byVariant)).toEqual([
      ['normal', 1],
      ['reverseHolofoil', 1],
    ]);
    const plain = await exportBinderEntries(t.db, 'plain');
    expect(plain.map((e) => [e.variant, e.quantity])).toEqual([['normal', 1]]);
  });

  it('adds stacked variants only once per card, however many pockets hold it', async () => {
    own(t.raw, 'zsv10.5b-105', 'normal');
    own(t.raw, 'zsv10.5b-105', 'reverseHolofoil');
    seedBinder(t.raw, 'dupes', 1, true);
    fillSlot(t.raw, 'dupes-p0-s0', 'zsv10.5b-105', 'normal');
    fillSlot(t.raw, 'dupes-p0-s1', 'zsv10.5b-105', 'normal');

    const entries = await exportBinderEntries(t.db, 'dupes');
    expect(entries.map((e) => [e.variant, e.quantity]).sort(byVariant)).toEqual([
      ['normal', 2],
      ['reverseHolofoil', 1],
    ]);
  });

  it('does not repeat a variant that has its own pocket as a stacked one', async () => {
    own(t.raw, 'zsv10.5b-105', 'normal');
    own(t.raw, 'zsv10.5b-105', 'reverseHolofoil');
    seedBinder(t.raw, 'own-pockets', 1, true);
    fillSlot(t.raw, 'own-pockets-p0-s0', 'zsv10.5b-105', 'normal');
    fillSlot(t.raw, 'own-pockets-p0-s1', 'zsv10.5b-105', 'reverseHolofoil');

    const entries = await exportBinderEntries(t.db, 'own-pockets');
    expect(entries.map((e) => [e.variant, e.quantity]).sort(byVariant)).toEqual([
      ['normal', 1],
      ['reverseHolofoil', 1],
    ]);
  });

  it('does not duplicate the base print when the stack pocket has no variant set', async () => {
    own(t.raw, 'zsv10.5b-105', 'normal');
    own(t.raw, 'zsv10.5b-105', 'reverseHolofoil');
    seedBinder(t.raw, 'unset', 1, true);
    fillSlot(t.raw, 'unset-p0-s0', 'zsv10.5b-105', null);

    const entries = await exportBinderEntries(t.db, 'unset');
    expect(entries.map((e) => [e.variant, e.quantity]).sort(byVariant)).toEqual([
      ['normal', 1],
      ['reverseHolofoil', 1],
    ]);
  });

  it('exports only the owned pockets of a template binder', async () => {
    const id = await createTemplateBinder(t.db, {
      name: 'Black Bolt',
      layout: '3x3',
      scope: { type: 'set', setId: 'zsv10.5b', mode: 'complete' },
    });
    own(t.raw, 'zsv10.5b-105', 'reverseHolofoil');

    const entries = await exportBinderEntries(t.db, id);
    expect(entries.map((e) => [e.cardName, e.variant, e.quantity])).toEqual([['Seismitoad', 'reverseHolofoil', 1]]);
    const resolution = await roundTrip(entries);
    expect(resolution.problems).toEqual([]);
  });

  it('exports the first owned variant in canonical order for an unkeyed pocket', async () => {
    const id = await createTemplateBinder(t.db, {
      name: 'Black Bolt',
      layout: '3x3',
      scope: { type: 'set', setId: 'zsv10.5b', mode: 'complete' },
    });
    // 'holofoil' sorts after '1stEditionHolofoil' alphabetically, but comes first canonically.
    own(t.raw, 'zsv10.5b-1', '1stEditionHolofoil');
    own(t.raw, 'zsv10.5b-1', 'holofoil');

    const entries = await exportBinderEntries(t.db, id);
    expect(entries.map((e) => [e.cardName, e.variant])).toEqual([['Mr. Mime, "the" mime', 'holofoil']]);
  });

  it('exports an empty collection as a header-only file', async () => {
    expect(await exportCollectionEntries(t.db)).toEqual([]);
  });

  it('rejects instead of dropping a row whose card is missing from the catalogue', async () => {
    t.raw.exec('PRAGMA foreign_keys = OFF');
    own(t.raw, 'ghost-1', 'normal');
    await expect(exportCollectionEntries(t.db)).rejects.toThrow('not in the catalogue');
    await expect(exportCollectionEntries(t.db)).rejects.toThrow(/ghost-1.*normal/);
  });
});

function cardIdOf(name: string): string {
  return (
    { Seismitoad: 'zsv10.5b-105', 'Mr. Mime, "the" mime': 'zsv10.5b-1', Mew: 'swsh9-TG12', Pikachu: 'np-7' } as Record<string, string>
  )[name];
}
