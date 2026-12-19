import { eq } from 'drizzle-orm';

import { placeIntoSlot } from '../../features/cards/placement';
import { assertSortableBinder, isFlexibleTemplateBinder } from '../binderGuards';
import { duplicateBinder } from '../binders';
import { applyImport, type MatchedImportRow } from '../importService';
import { cards } from '../schema';
import { stackVariants, unstackVariants } from '../stackingService';
import {
  binderPockets,
  collectionRows,
  fillSlot,
  openTestDb,
  own,
  seedBinder,
  seedCards,
  type TestDb,
} from './helpers/nodeSqliteDb';

// Placement asks for colour work on a timer that would outlive the test's database.
jest.mock('../../features/colour/colourQueue', () => ({ requestColourWork: jest.fn() }));
jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `uuid-${++n}` };
});

/**
 * Collection-only writes refuse template binders (backlog #25): a template's pockets are laid
 * out from its scope, so these writes would break that layout.
 */

let t: TestDb;
beforeEach(() => {
  t = openTestDb();
  seedCards(t.raw, [
    { id: 'c1', variants: ['normal', 'holofoil'] },
    { id: 'c2', variants: ['normal'] },
  ]);
  seedBinder(t.raw, 'tpl', 1, false);
  t.raw
    .prepare("UPDATE binders SET kind = 'template', template_scope = ? WHERE id = 'tpl'")
    .run(JSON.stringify({ type: 'set', setId: 'set1', mode: 'complete' }));
});
afterEach(() => {
  jest.restoreAllMocks();
  t.close();
});

const binderCount = () => Number((t.raw.prepare('SELECT count(*) AS n FROM binders').get() as { n: number }).n);

const matchedRow = (cardId: string, variant: string): MatchedImportRow => ({
  row: {
    line: 2,
    name: null,
    setCode: null,
    setName: null,
    number: null,
    quantity: 1,
    variantHint: null,
    variantRaw: null,
    condition: null,
  },
  cardId,
  cardName: cardId,
  setId: 'set1',
  variant,
  variantWarning: null,
});

describe('collection-binder guards', () => {
  it('applyImport refuses a template binder', () => {
    const before = binderPockets(t.raw, 'tpl');
    expect(() => applyImport(t.db, 'tpl', [matchedRow('c2', 'normal')])).toThrow('collection binders only');
    expect(binderPockets(t.raw, 'tpl')).toEqual(before);
    expect(collectionRows(t.raw)).toEqual([]);
  });

  it('duplicateBinder refuses a template binder', async () => {
    await expect(duplicateBinder(t.db, 'tpl')).rejects.toThrow('collection binders only');
    expect(binderCount()).toBe(1);
  });

  it('mirror capture write refuses a template binder', () => {
    // Mirror capture writes each pocket through placeIntoSlot with neverStack.
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const card = t.db.select().from(cards).where(eq(cards.id, 'c2')).all()[0];
    expect(placeIntoSlot(t.db, 'tpl', 'tpl-p0-s0', card, 'normal', { neverStack: true })).toBe(false);
    expect(binderPockets(t.raw, 'tpl')[0]).toMatchObject({ card_id: null, variant: null });
    expect(collectionRows(t.raw)).toEqual([]);
  });

  it('setStacking refuses a template binder (on and off)', () => {
    fillSlot(t.raw, 'tpl-p0-s0', 'c1', 'normal');
    fillSlot(t.raw, 'tpl-p0-s1', 'c1', 'holofoil');
    own(t.raw, 'c1', 'normal');
    own(t.raw, 'c1', 'holofoil');
    const before = binderPockets(t.raw, 'tpl');
    expect(() => stackVariants(t.db, 'tpl')).toThrow('collection binders only');
    expect(() => unstackVariants(t.db, 'tpl')).toThrow('collection binders only');
    expect(binderPockets(t.raw, 'tpl')).toEqual(before);
    const row = t.raw.prepare("SELECT variant_stacking FROM binders WHERE id = 'tpl'").get() as {
      variant_stacking: number;
    };
    expect(row.variant_stacking).toBe(0);
  });

  it('the guarded writes still work on a collection binder', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    seedBinder(t.raw, 'col', 1, false);
    const card = t.db.select().from(cards).where(eq(cards.id, 'c2')).all()[0];
    expect(placeIntoSlot(t.db, 'col', 'col-p0-s0', card, 'normal', { neverStack: true })).toBe(true);
    expect(applyImport(t.db, 'col', [matchedRow('c1', 'normal')]).pocketsFilled).toBe(1);
    expect(() => stackVariants(t.db, 'col')).not.toThrow();
    expect(() => unstackVariants(t.db, 'col')).not.toThrow();
    await expect(duplicateBinder(t.db, 'col')).resolves.toMatchObject({ kind: 'collection' });
  });
});

describe('sortable-binder guards', () => {
  const cases: { label: string; kind: 'collection' | 'template'; templateScope: unknown; flexible: boolean }[] = [
    { label: 'collection', kind: 'collection', templateScope: null, flexible: false },
    { label: 'artist', kind: 'template', templateScope: { type: 'artist', artist: 'Ann', extras: [] }, flexible: true },
    // Artist scopes stored before extras existed still count.
    { label: 'old artist', kind: 'template', templateScope: { type: 'artist', artist: 'Ann' }, flexible: true },
    {
      label: 'Pokémon',
      kind: 'template',
      templateScope: { type: 'pokemon', dex: 25, mode: 'master', extras: [] },
      flexible: true,
    },
    { label: 'set', kind: 'template', templateScope: { type: 'set', setId: 'set1', mode: 'complete' }, flexible: false },
    { label: 'Pokédex', kind: 'template', templateScope: { type: 'pokedex', from: 1, to: 151 }, flexible: false },
    { label: 'unparsable', kind: 'template', templateScope: { type: 'artist' }, flexible: false },
  ];

  it.each(cases)('$label', ({ kind, templateScope, flexible }) => {
    // templateScope is a JSON column; the guards must cope with any stored value.
    const binder = { kind, templateScope: templateScope as never };
    expect(isFlexibleTemplateBinder(binder)).toBe(flexible);
    if (kind === 'collection' || flexible) {
      expect(() => assertSortableBinder(binder)).not.toThrow();
    } else {
      expect(() => assertSortableBinder(binder)).toThrow('collection binders or flexible templates only');
    }
  });
});
