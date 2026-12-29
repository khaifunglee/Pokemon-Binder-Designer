import { eq } from 'drizzle-orm';

import { MAX_GROWN_SLOT_ROWS } from '../../lib/import/limits';
import type { ImportRow } from '../../lib/import/types';
import { PLACE_MARKS_OWNED_KEY } from '../../lib/settings';
import { UserFacingError } from '../../lib/userFacingError';
import { useUiStore } from '../../state/uiStore';
import { placeIntoSlot } from '../../features/cards/placement';
import { requestColourWork } from '../../features/colour/colourQueue';
import { markOwnedSync, setOwnedState } from '../collectionService';
import { applyImport, applyImportOwnedOnly, type MatchedImportRow } from '../importService';
import { cards } from '../schema';
import { clearCatalogueCache, createTemplateBinder } from '../templateService';
import { loadVariantSources } from '../variantSources';
import { mergeSlotVariant, swapSlotContents } from '../slots';
import { countStackOff, countStackOn, stackVariants, unstackVariants } from '../stackingService';
import {
  binderPockets,
  collectionRows,
  fillSlot,
  openTestDb,
  own,
  seedBinder,
  seedCards,
  seedCatalogue,
  setSettingRaw,
  type TestDb,
} from './helpers/nodeSqliteDb';

// Placement asks for colour work on a 3 s timer that would outlive the test's database.
jest.mock('../../features/colour/colourQueue', () => ({ requestColourWork: jest.fn() }));
jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `uuid-${++n}` };
});

/**
 * Step 4a services against the real migrations (node:sqlite through the
 * drizzle expo-sqlite session; see helpers/nodeSqliteDb.ts).
 */

let t: TestDb;
beforeEach(() => {
  t = openTestDb();
  seedCards(t.raw, [
    { id: 'c1', variants: ['normal', 'holofoil', 'reverseHolofoil'] },
    { id: 'c2', variants: ['holofoil', 'reverseHolofoil'] },
    { id: 'c3', variants: ['normal'] },
  ]);
});
afterEach(() => t.close());

const slotId = (binder: string, page: number, slot: number) => `${binder}-p${page}-s${slot}`;
const pageCount = (binderId: string) =>
  Number((t.raw.prepare('SELECT count(*) AS n FROM pages WHERE binder_id = ?').get(binderId) as { n: number }).n);
const slotRow = (id: string) =>
  ({ ...(t.raw.prepare('SELECT * FROM slots WHERE id = ?').get(id) as object) }) as {
    id: string;
    page_id: string;
    slot_index: number;
    card_id: string | null;
    variant: string | null;
    condition: string | null;
  };
// SlotRow in camelCase, as the screens pass it.
const slotVm = (id: string) => {
  const row = t.raw.prepare('SELECT * FROM slots WHERE id = ?').get(id) as Record<string, unknown>;
  return {
    id: String(row.id),
    pageId: String(row.page_id),
    slotIndex: Number(row.slot_index),
    cardId: (row.card_id as string | null) ?? null,
    variant: (row.variant as string | null) ?? null,
    condition: (row.condition as string | null) ?? null,
    dexNumber: (row.dex_number as number | null) ?? null,
    seenCardId: (row.seen_card_id as string | null) ?? null,
  };
};

describe('markOwnedSync', () => {
  it('never clears has_spares when the new entry has no spares', () => {
    own(t.raw, 'c1', 'normal', true);
    t.db.transaction((tx) => markOwnedSync(tx, [{ cardId: 'c1', variant: 'normal', spares: false }]));
    expect(collectionRows(t.raw)).toEqual([{ card_id: 'c1', variant: 'normal', has_spares: 1 }]);
  });

  it('sets has_spares on an existing row', () => {
    own(t.raw, 'c1', 'normal', false);
    t.db.transaction((tx) => markOwnedSync(tx, [{ cardId: 'c1', variant: 'normal', spares: true }]));
    expect(collectionRows(t.raw)).toEqual([{ card_id: 'c1', variant: 'normal', has_spares: 1 }]);
  });

  it('collapses the same print listed twice in one call into one row, spares if either says so', () => {
    t.db.transaction((tx) =>
      markOwnedSync(tx, [
        { cardId: 'c1', variant: 'normal', spares: true },
        { cardId: 'c1', variant: 'normal', spares: false },
      ]),
    );
    expect(collectionRows(t.raw)).toEqual([{ card_id: 'c1', variant: 'normal', has_spares: 1 }]);
  });
});

describe('setOwnedState', () => {
  it('setOwnedState writes the final state of a tap burst in one go', async () => {
    await setOwnedState(t.db, 'c1', 'normal', { spares: true });
    expect(collectionRows(t.raw)).toEqual([{ card_id: 'c1', variant: 'normal', has_spares: 1 }]);
    await setOwnedState(t.db, 'c1', 'normal', { spares: false });
    expect(collectionRows(t.raw)).toEqual([{ card_id: 'c1', variant: 'normal', has_spares: 0 }]);
    await setOwnedState(t.db, 'c1', 'normal', null);
    expect(collectionRows(t.raw)).toEqual([]);
  });

  it('setOwnedState is idempotent: writing the same state twice changes nothing', async () => {
    own(t.raw, 'c1', 'normal', true);
    await setOwnedState(t.db, 'c1', 'normal', { spares: true });
    await setOwnedState(t.db, 'c1', 'normal', null);
    await setOwnedState(t.db, 'c1', 'normal', null);
    expect(collectionRows(t.raw)).toEqual([]);
  });

  it('un-owning then re-owning clears spares', async () => {
    // The checklist re-owns with { spares: false }, so spares never survive an un-own.
    own(t.raw, 'c1', 'normal', true);
    await setOwnedState(t.db, 'c1', 'normal', null);
    await setOwnedState(t.db, 'c1', 'normal', { spares: false });
    expect(collectionRows(t.raw)).toEqual([{ card_id: 'c1', variant: 'normal', has_spares: 0 }]);
  });

  it('un-owning on the checklist never changes pockets', async () => {
    seedBinder(t.raw, 'b1', 1, true);
    fillSlot(t.raw, slotId('b1', 0, 0), 'c1', 'normal');
    own(t.raw, 'c1', 'normal');
    await setOwnedState(t.db, 'c1', 'normal', null);
    expect(binderPockets(t.raw, 'b1')[0]).toEqual({ id: slotId('b1', 0, 0), card_id: 'c1', variant: 'normal' });
  });
});

describe('stackVariants / unstackVariants', () => {
  const stackingFlag = (binderId: string) =>
    Number(
      (t.raw.prepare('SELECT variant_stacking AS on_ FROM binders WHERE id = ?').get(binderId) as { on_: number }).on_,
    );

  it('stacking turns the setting on in the same write, even with nothing to merge', () => {
    seedBinder(t.raw, 'b1', 1, false);
    fillSlot(t.raw, slotId('b1', 0, 0), 'c1', 'normal');
    expect(stackVariants(t.db, 'b1')).toBe(0);
    expect(stackingFlag('b1')).toBe(1);
  });

  // Makes any pocket write fail after the setting write in the same transaction.
  const failPocketWrites = () =>
    t.raw.exec(
      "CREATE TRIGGER fail_slot_update BEFORE UPDATE ON slots BEGIN SELECT RAISE(ABORT, 'boom'); END;",
    );

  it('a failed stack leaves both the setting and the pockets unchanged', () => {
    seedBinder(t.raw, 'b1', 1, false);
    fillSlot(t.raw, slotId('b1', 0, 0), 'c1', 'normal');
    fillSlot(t.raw, slotId('b1', 0, 1), 'c1', 'holofoil');
    failPocketWrites();
    expect(() => stackVariants(t.db, 'b1')).toThrow();
    expect(stackingFlag('b1')).toBe(0);
    expect(binderPockets(t.raw, 'b1')[1]).toMatchObject({ card_id: 'c1', variant: 'holofoil' });
    expect(collectionRows(t.raw)).toEqual([]);
  });

  it('a failed split leaves both the setting and the pockets unchanged', () => {
    seedBinder(t.raw, 'b1', 1, true);
    fillSlot(t.raw, slotId('b1', 0, 0), 'c1', 'normal');
    own(t.raw, 'c1', 'holofoil');
    failPocketWrites();
    expect(() => unstackVariants(t.db, 'b1')).toThrow();
    expect(stackingFlag('b1')).toBe(1);
    expect(binderPockets(t.raw, 'b1')[1]).toMatchObject({ card_id: null });
  });

  it('splitting turns the setting off in the same write, even with nothing to split', () => {
    seedBinder(t.raw, 'b1', 1, true);
    fillSlot(t.raw, slotId('b1', 0, 0), 'c1', 'normal');
    expect(unstackVariants(t.db, 'b1')).toBe(0);
    expect(stackingFlag('b1')).toBe(0);
  });

  it('stacking keeps the spares of a merged variant', () => {
    seedBinder(t.raw, 'b1', 1, false);
    fillSlot(t.raw, slotId('b1', 0, 0), 'c1', 'normal');
    fillSlot(t.raw, slotId('b1', 0, 1), 'c1', 'reverseHolofoil');
    own(t.raw, 'c1', 'reverseHolofoil', true);
    expect(stackVariants(t.db, 'b1')).toBe(1);
    expect(collectionRows(t.raw)).toEqual([{ card_id: 'c1', variant: 'reverseHolofoil', has_spares: 1 }]);
  });

  it('stacking marks a merged variant owned even when placing does not mark owned', () => {
    setSettingRaw(t.raw, PLACE_MARKS_OWNED_KEY, 'false');
    seedBinder(t.raw, 'b1', 1, false);
    fillSlot(t.raw, slotId('b1', 0, 0), 'c1', 'normal');
    fillSlot(t.raw, slotId('b1', 0, 1), 'c1', 'holofoil');
    stackVariants(t.db, 'b1');
    expect(collectionRows(t.raw)).toEqual([{ card_id: 'c1', variant: 'holofoil', has_spares: 0 }]);
  });

  it('countStackOn / countStackOff match what the operations then do', () => {
    seedBinder(t.raw, 'b1', 1, false);
    fillSlot(t.raw, slotId('b1', 0, 0), 'c1', 'normal');
    fillSlot(t.raw, slotId('b1', 0, 1), 'c1', 'holofoil');
    fillSlot(t.raw, slotId('b1', 0, 2), 'c2', 'holofoil');
    own(t.raw, 'c2', 'reverseHolofoil');
    const on = countStackOn(t.db, 'b1');
    expect(stackVariants(t.db, 'b1')).toBe(on);
    const off = countStackOff(t.db, 'b1');
    expect(unstackVariants(t.db, 'b1')).toBe(off);
    expect(off).toBe(2); // c1 holofoil back, c2 reverseHolofoil new
  });

  it('unstack gives a pocket to a variant owned only through another binder or the checklist', () => {
    seedBinder(t.raw, 'b1', 1, true);
    fillSlot(t.raw, slotId('b1', 0, 0), 'c3', 'normal');
    own(t.raw, 'c1', 'holofoil'); // c1 not in b1: no pocket
    seedBinder(t.raw, 'b2', 1, true);
    fillSlot(t.raw, slotId('b2', 0, 0), 'c2', 'holofoil');
    own(t.raw, 'c2', 'reverseHolofoil');
    fillSlot(t.raw, slotId('b1', 0, 1), 'c2', 'holofoil');
    expect(unstackVariants(t.db, 'b1')).toBe(1);
    expect(binderPockets(t.raw, 'b1')[2]).toMatchObject({ card_id: 'c2', variant: 'reverseHolofoil' });
  });

  it('unstack never fills an empty pocket before the card, so the card stays put across on/off', () => {
    seedBinder(t.raw, 'b1', 1, false);
    fillSlot(t.raw, slotId('b1', 0, 2), 'c1', 'normal');
    fillSlot(t.raw, slotId('b1', 0, 3), 'c1', 'reverseHolofoil');
    stackVariants(t.db, 'b1');
    expect(unstackVariants(t.db, 'b1')).toBe(1);
    const pockets = binderPockets(t.raw, 'b1');
    expect(pockets.slice(0, 4).map((p) => p.variant)).toEqual([null, null, 'normal', 'reverseHolofoil']);
    stackVariants(t.db, 'b1');
    expect(binderPockets(t.raw, 'b1')[2]).toMatchObject({ card_id: 'c1', variant: 'normal' });
  });

  it('unstack fills the next empty pockets after the card, then adds whole pages', () => {
    seedBinder(t.raw, 'b1', 1, true);
    for (let s = 0; s < 8; s++) fillSlot(t.raw, slotId('b1', 0, s), 'c3', 'normal');
    fillSlot(t.raw, slotId('b1', 0, 8), 'c1', 'normal');
    own(t.raw, 'c1', 'holofoil');
    own(t.raw, 'c1', 'reverseHolofoil');
    expect(unstackVariants(t.db, 'b1')).toBe(2);
    expect(pageCount('b1')).toBe(2);
    const pockets = binderPockets(t.raw, 'b1');
    expect(pockets).toHaveLength(18);
    expect(pockets.slice(9, 11).map((p) => p.variant)).toEqual(['holofoil', 'reverseHolofoil']);
  });

  it('on -> off -> on -> off keeps every variant and stops growing after the first cycle', () => {
    seedBinder(t.raw, 'b1', 1, false);
    fillSlot(t.raw, slotId('b1', 0, 0), 'c1', 'normal');
    fillSlot(t.raw, slotId('b1', 0, 1), 'c1', 'holofoil');
    fillSlot(t.raw, slotId('b1', 0, 2), 'c1', 'reverseHolofoil');
    fillSlot(t.raw, slotId('b1', 0, 3), 'c2', 'holofoil');
    fillSlot(t.raw, slotId('b1', 0, 4), 'c3', null);
    own(t.raw, 'c3', 'normal');
    const prints = () =>
      new Set(binderPockets(t.raw, 'b1').filter((p) => p.card_id).map((p) => `${p.card_id}:${p.variant}`));
    const before = prints();

    stackVariants(t.db, 'b1');
    unstackVariants(t.db, 'b1');
    const pagesAfterFirst = pageCount('b1');
    const printsAfterFirst = prints();
    for (const print of before) expect(printsAfterFirst).toContain(print);

    stackVariants(t.db, 'b1');
    unstackVariants(t.db, 'b1');
    expect(pageCount('b1')).toBe(pagesAfterFirst);
    expect(prints()).toEqual(printsAfterFirst);
  });

  it('a stacking toggle in one binder never touches another binder', () => {
    seedBinder(t.raw, 'b1', 1, false);
    seedBinder(t.raw, 'b2', 1, false);
    fillSlot(t.raw, slotId('b1', 0, 0), 'c1', 'normal');
    fillSlot(t.raw, slotId('b1', 0, 1), 'c1', 'holofoil');
    fillSlot(t.raw, slotId('b2', 0, 0), 'c1', 'normal');
    fillSlot(t.raw, slotId('b2', 0, 1), 'c1', 'holofoil');
    stackVariants(t.db, 'b1');
    expect(binderPockets(t.raw, 'b2').slice(0, 2).map((p) => p.variant)).toEqual(['normal', 'holofoil']);
  });
});

describe('placeIntoSlot', () => {
  const card = (id: string) => t.db.select().from(cards).where(eq(cards.id, id)).all()[0];
  // Alert is mocked by the jest-expo preset; keep the console clean on expected failures.
  beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));

  it('marks a placed card owned by default (setting absent)', () => {
    seedBinder(t.raw, 'b1', 1, false);
    expect(placeIntoSlot(t.db, 'b1', slotId('b1', 0, 0), card('c1'))).toBe(true);
    expect(binderPockets(t.raw, 'b1')[0]).toMatchObject({ card_id: 'c1', variant: 'normal' });
    expect(collectionRows(t.raw)).toEqual([{ card_id: 'c1', variant: 'normal', has_spares: 0 }]);
  });

  it('does not start colour work after a placement (only a Colour preview does)', () => {
    seedBinder(t.raw, 'b1', 1, false);
    jest.mocked(requestColourWork).mockClear();
    placeIntoSlot(t.db, 'b1', slotId('b1', 0, 0), card('c1'));
    expect(requestColourWork).not.toHaveBeenCalled();
  });

  it('marks nothing owned with the setting off', () => {
    setSettingRaw(t.raw, PLACE_MARKS_OWNED_KEY, 'false');
    seedBinder(t.raw, 'b1', 1, false);
    placeIntoSlot(t.db, 'b1', slotId('b1', 0, 0), card('c1'));
    expect(collectionRows(t.raw)).toEqual([]);
  });

  it('a garbage setting value counts as on', () => {
    setSettingRaw(t.raw, PLACE_MARKS_OWNED_KEY, 'nope');
    seedBinder(t.raw, 'b1', 1, false);
    placeIntoSlot(t.db, 'b1', slotId('b1', 0, 0), card('c1'));
    expect(collectionRows(t.raw)).toHaveLength(1);
  });

  it('sets spares on a second copy placed in another binder', () => {
    seedBinder(t.raw, 'b1', 1, false);
    seedBinder(t.raw, 'b2', 1, false);
    placeIntoSlot(t.db, 'b1', slotId('b1', 0, 0), card('c1'));
    placeIntoSlot(t.db, 'b2', slotId('b2', 0, 0), card('c1'));
    expect(collectionRows(t.raw)).toEqual([{ card_id: 'c1', variant: 'normal', has_spares: 1 }]);
  });

  it('sets spares on a second copy in the same binder', () => {
    seedBinder(t.raw, 'b1', 1, true);
    placeIntoSlot(t.db, 'b1', slotId('b1', 0, 0), card('c1'));
    placeIntoSlot(t.db, 'b1', slotId('b1', 0, 1), card('c1'));
    expect(binderPockets(t.raw, 'b1').filter((p) => p.card_id === 'c1')).toHaveLength(2);
    expect(collectionRows(t.raw)).toEqual([{ card_id: 'c1', variant: 'normal', has_spares: 1 }]);
  });

  it('re-placing a print over its own pocket does not set spares', () => {
    seedBinder(t.raw, 'b1', 1, false);
    placeIntoSlot(t.db, 'b1', slotId('b1', 0, 0), card('c1'));
    placeIntoSlot(t.db, 'b1', slotId('b1', 0, 0), card('c1'));
    expect(collectionRows(t.raw)).toEqual([{ card_id: 'c1', variant: 'normal', has_spares: 0 }]);
  });

  it('placing never clears existing spares', () => {
    own(t.raw, 'c1', 'normal', true);
    seedBinder(t.raw, 'b1', 1, false);
    placeIntoSlot(t.db, 'b1', slotId('b1', 0, 0), card('c1'));
    expect(collectionRows(t.raw)).toEqual([{ card_id: 'c1', variant: 'normal', has_spares: 1 }]);
  });

  it('with stacking, another variant does not fill the tapped pocket, is owned even with the setting off, and flashes the keeper', () => {
    setSettingRaw(t.raw, PLACE_MARKS_OWNED_KEY, 'false');
    seedBinder(t.raw, 'b1', 1, true);
    fillSlot(t.raw, slotId('b1', 0, 3), 'c1', 'normal');
    placeIntoSlot(t.db, 'b1', slotId('b1', 0, 0), card('c1'), 'reverseHolofoil');
    expect(binderPockets(t.raw, 'b1')[0]).toMatchObject({ card_id: null });
    expect(collectionRows(t.raw)).toEqual([{ card_id: 'c1', variant: 'reverseHolofoil', has_spares: 0 }]);
    expect(useUiStore.getState().lastPlacedSlotId).toBe(slotId('b1', 0, 3));
  });

  it('mirror capture (neverStack) fills the tapped pocket even with stacking on', () => {
    seedBinder(t.raw, 'b1', 1, true);
    fillSlot(t.raw, slotId('b1', 0, 0), 'c1', 'normal');
    placeIntoSlot(t.db, 'b1', slotId('b1', 0, 1), card('c1'), 'reverseHolofoil', { neverStack: true });
    expect(binderPockets(t.raw, 'b1')[1]).toMatchObject({ card_id: 'c1', variant: 'reverseHolofoil' });
  });

  it('replacing a card in a pocket never un-owns the card it replaced', () => {
    seedBinder(t.raw, 'b1', 1, false);
    placeIntoSlot(t.db, 'b1', slotId('b1', 0, 0), card('c1'));
    placeIntoSlot(t.db, 'b1', slotId('b1', 0, 0), card('c3'));
    expect(collectionRows(t.raw).map((r) => r.card_id)).toEqual(['c1', 'c3']);
  });

  it('places a card whose base print is not normal with its own first variant', () => {
    seedBinder(t.raw, 'b1', 1, false);
    placeIntoSlot(t.db, 'b1', slotId('b1', 0, 0), card('c2'));
    expect(binderPockets(t.raw, 'b1')[0]).toMatchObject({ card_id: 'c2', variant: 'holofoil' });
  });

  it('returns false and writes nothing for a missing binder', () => {
    expect(placeIntoSlot(t.db, 'nope', 'nope-slot', card('c1'))).toBe(false);
    expect(collectionRows(t.raw)).toEqual([]);
  });
});

describe('drag-merge and swap', () => {
  it('merge empties the source, keeps the target, and owns the source variant with the setting off', () => {
    setSettingRaw(t.raw, PLACE_MARKS_OWNED_KEY, 'false');
    seedBinder(t.raw, 'b1', 1, true);
    fillSlot(t.raw, slotId('b1', 0, 0), 'c1', 'normal');
    fillSlot(t.raw, slotId('b1', 0, 1), 'c1', 'reverseHolofoil');
    mergeSlotVariant(t.db, slotVm(slotId('b1', 0, 1)), slotVm(slotId('b1', 0, 0)));
    expect(binderPockets(t.raw, 'b1').slice(0, 2)).toEqual([
      { id: slotId('b1', 0, 0), card_id: 'c1', variant: 'normal' },
      { id: slotId('b1', 0, 1), card_id: null, variant: null },
    ]);
    expect(collectionRows(t.raw)).toEqual([{ card_id: 'c1', variant: 'reverseHolofoil', has_spares: 0 }]);
  });

  it('merge keeps existing spares on the source variant', () => {
    seedBinder(t.raw, 'b1', 1, true);
    fillSlot(t.raw, slotId('b1', 0, 1), 'c1', 'reverseHolofoil');
    own(t.raw, 'c1', 'reverseHolofoil', true);
    mergeSlotVariant(t.db, slotVm(slotId('b1', 0, 1)), slotVm(slotId('b1', 0, 0)));
    expect(collectionRows(t.raw)).toEqual([{ card_id: 'c1', variant: 'reverseHolofoil', has_spares: 1 }]);
  });

  it('merge of a null-variant source changes nothing', () => {
    seedBinder(t.raw, 'b1', 1, true);
    fillSlot(t.raw, slotId('b1', 0, 1), 'c1', null);
    mergeSlotVariant(t.db, slotVm(slotId('b1', 0, 1)), slotVm(slotId('b1', 0, 0)));
    expect(binderPockets(t.raw, 'b1')[1]).toMatchObject({ card_id: 'c1', variant: null });
    expect(collectionRows(t.raw)).toEqual([]);
  });

  it('swap with an empty pocket moves the card and changes no ownership', () => {
    seedBinder(t.raw, 'b1', 1, true);
    fillSlot(t.raw, slotId('b1', 0, 0), 'c1', 'normal');
    swapSlotContents(t.db, slotVm(slotId('b1', 0, 0)), slotVm(slotId('b1', 0, 5)));
    expect(slotRow(slotId('b1', 0, 5))).toMatchObject({ card_id: 'c1', variant: 'normal' });
    expect(slotRow(slotId('b1', 0, 0))).toMatchObject({ card_id: null });
    expect(collectionRows(t.raw)).toEqual([]);
  });
});

describe('stale pocket moves (the UI picked a card up before the binder changed)', () => {
  const changed = 'This binder changed. Pick the card again.';

  it('refuses a swap when a re-sort changed the source between pick-up and drop', () => {
    seedBinder(t.raw, 'b1', 1, false);
    fillSlot(t.raw, slotId('b1', 0, 0), 'c1', 'normal');
    const source = slotVm(slotId('b1', 0, 0));
    const target = slotVm(slotId('b1', 0, 5));
    fillSlot(t.raw, slotId('b1', 0, 0), 'c2', 'holofoil');
    const before = binderPockets(t.raw, 'b1');

    expect(() => swapSlotContents(t.db, source, target)).toThrow(changed);
    expect(binderPockets(t.raw, 'b1')).toEqual(before);
  });

  it('refuses a swap when the source page was deleted', () => {
    seedBinder(t.raw, 'b1', 2, false);
    fillSlot(t.raw, slotId('b1', 0, 0), 'c1', 'normal');
    fillSlot(t.raw, slotId('b1', 1, 0), 'c2', 'holofoil');
    const source = slotVm(slotId('b1', 0, 0));
    const target = slotVm(slotId('b1', 1, 0));
    t.raw.prepare('DELETE FROM pages WHERE id = ?').run('b1-p0');
    const before = binderPockets(t.raw, 'b1');

    expect(() => swapSlotContents(t.db, source, target)).toThrow(changed);
    expect(binderPockets(t.raw, 'b1')).toEqual(before);
  });

  it('refuses a merge when the source changed', () => {
    seedBinder(t.raw, 'b1', 1, true);
    fillSlot(t.raw, slotId('b1', 0, 0), 'c1', 'normal');
    fillSlot(t.raw, slotId('b1', 0, 1), 'c1', 'reverseHolofoil');
    const source = slotVm(slotId('b1', 0, 1));
    const target = slotVm(slotId('b1', 0, 0));
    fillSlot(t.raw, slotId('b1', 0, 1), 'c2', 'holofoil');
    const before = binderPockets(t.raw, 'b1');

    expect(() => mergeSlotVariant(t.db, source, target)).toThrow(changed);
    expect(binderPockets(t.raw, 'b1')).toEqual(before);
    expect(collectionRows(t.raw)).toEqual([]);
  });

  it('refuses a merge when the target changed, so the source card is not lost', () => {
    seedBinder(t.raw, 'b1', 1, true);
    fillSlot(t.raw, slotId('b1', 0, 0), 'c1', 'normal');
    fillSlot(t.raw, slotId('b1', 0, 1), 'c1', 'reverseHolofoil');
    const source = slotVm(slotId('b1', 0, 1));
    const target = slotVm(slotId('b1', 0, 0));
    fillSlot(t.raw, slotId('b1', 0, 0), null, null);
    const before = binderPockets(t.raw, 'b1');

    expect(() => mergeSlotVariant(t.db, source, target)).toThrow(changed);
    expect(binderPockets(t.raw, 'b1')).toEqual(before);
    expect(collectionRows(t.raw)).toEqual([]);
  });

  it('swaps both pockets, condition included, using the stored values', () => {
    seedBinder(t.raw, 'b1', 1, false);
    fillSlot(t.raw, slotId('b1', 0, 0), 'c1', 'normal');
    fillSlot(t.raw, slotId('b1', 0, 1), 'c2', 'holofoil');
    const source = slotVm(slotId('b1', 0, 0));
    const target = slotVm(slotId('b1', 0, 1));
    t.raw.prepare("UPDATE slots SET condition = 'LP' WHERE id = ?").run(source.id);

    swapSlotContents(t.db, source, target);

    expect(slotRow(source.id)).toMatchObject({ card_id: 'c2', variant: 'holofoil', condition: null });
    expect(slotRow(target.id)).toMatchObject({ card_id: 'c1', variant: 'normal', condition: 'LP' });
  });
});

describe('applyImport', () => {
  const row = (line: number, quantity: number): ImportRow => ({
    line,
    name: null,
    setCode: null,
    setName: null,
    number: null,
    quantity,
    variantHint: null,
    variantRaw: null,
    condition: null,
  });
  const matched = (cardId: string, variant: string, quantity: number, line = 2): MatchedImportRow => ({
    row: row(line, quantity),
    cardId,
    cardName: cardId,
    setId: 'set1',
    variant,
    variantWarning: null,
  });

  it('marks owned whatever the placing setting says', () => {
    setSettingRaw(t.raw, PLACE_MARKS_OWNED_KEY, 'false');
    seedBinder(t.raw, 'b1', 1, false);
    applyImport(t.db, 'b1', [matched('c1', 'normal', 1)]);
    expect(collectionRows(t.raw)).toEqual([{ card_id: 'c1', variant: 'normal', has_spares: 0 }]);
  });

  it('re-importing a file adds no pockets and never clears spares', () => {
    seedBinder(t.raw, 'b1', 1, false);
    const first = applyImport(t.db, 'b1', [matched('c1', 'normal', 3), matched('c3', 'normal', 1, 3)]);
    expect(first).toEqual({ pocketsFilled: 2, pagesAdded: 0, sparesMarked: 1, firstPage: 1, lastPage: 1 });
    const second = applyImport(t.db, 'b1', [matched('c1', 'normal', 1), matched('c3', 'normal', 1, 3)]);
    expect(second.pocketsFilled).toBe(0);
    expect(collectionRows(t.raw)).toEqual([
      { card_id: 'c1', variant: 'normal', has_spares: 1 },
      { card_id: 'c3', variant: 'normal', has_spares: 0 },
    ]);
  });

  it('with stacking, gives a card one pocket for all its variants', () => {
    seedBinder(t.raw, 'b1', 1, true);
    const result = applyImport(t.db, 'b1', [
      matched('c1', 'normal', 1),
      matched('c1', 'holofoil', 1, 3),
      matched('c1', 'reverseHolofoil', 1, 4),
    ]);
    expect(result.pocketsFilled).toBe(1);
    expect(collectionRows(t.raw)).toHaveLength(3);
  });

  it('fills pockets in page order after existing cards and adds exactly enough pages', () => {
    seedBinder(t.raw, 'b1', 1, false);
    for (let s = 0; s < 8; s++) fillSlot(t.raw, slotId('b1', 0, s), 'c3', 'normal');
    const result = applyImport(t.db, 'b1', [
      matched('c1', 'normal', 1),
      matched('c1', 'holofoil', 1, 3),
      matched('c2', 'holofoil', 1, 4),
    ]);
    expect(result).toEqual({ pocketsFilled: 3, pagesAdded: 1, sparesMarked: 0, firstPage: 1, lastPage: 2 });
    const pockets = binderPockets(t.raw, 'b1');
    expect(pockets[8]).toMatchObject({ card_id: 'c1', variant: 'normal' });
    expect(pockets[9]).toMatchObject({ card_id: 'c1', variant: 'holofoil' });
    expect(pockets[10]).toMatchObject({ card_id: 'c2', variant: 'holofoil' });
  });

  it('places new prints as one block after a gap too small for them', () => {
    seedBinder(t.raw, 'b1', 2, false);
    fillSlot(t.raw, slotId('b1', 0, 0), 'c3', 'normal');
    fillSlot(t.raw, slotId('b1', 0, 3), 'c3', 'normal');
    const result = applyImport(t.db, 'b1', [
      matched('c1', 'normal', 1),
      matched('c1', 'holofoil', 1, 3),
      matched('c2', 'holofoil', 1, 4),
    ]);
    expect(result).toMatchObject({ pocketsFilled: 3, pagesAdded: 0, firstPage: 1, lastPage: 1 });
    const pockets = binderPockets(t.raw, 'b1');
    expect(pockets[1].card_id).toBeNull();
    expect(pockets[2].card_id).toBeNull();
    expect(pockets.slice(4, 7).map((p) => p.card_id)).toEqual(['c1', 'c1', 'c2']);
  });

  it('puts a block on a new page when the binder is full, adding exactly one page', () => {
    seedBinder(t.raw, 'b1', 1, false);
    for (let s = 0; s < 9; s++) fillSlot(t.raw, slotId('b1', 0, s), 'c3', 'normal');
    const result = applyImport(t.db, 'b1', [
      matched('c1', 'normal', 1),
      matched('c1', 'holofoil', 1, 3),
      matched('c2', 'holofoil', 1, 4),
    ]);
    expect(result).toMatchObject({ pagesAdded: 1, firstPage: 2, lastPage: 2 });
    expect(binderPockets(t.raw, 'b1').slice(9, 12).map((p) => p.card_id)).toEqual(['c1', 'c1', 'c2']);
  });

  it('reports no pages when every print is already in the binder', () => {
    seedBinder(t.raw, 'b1', 1, false);
    fillSlot(t.raw, slotId('b1', 0, 0), 'c1', 'normal');
    const result = applyImport(t.db, 'b1', [matched('c1', 'normal', 1)]);
    expect(result).toMatchObject({ pocketsFilled: 0, pagesAdded: 0, firstPage: null, lastPage: null });
    expect(collectionRows(t.raw)).toEqual([{ card_id: 'c1', variant: 'normal', has_spares: 0 }]);
  });

  describe('backup size limit', () => {
    /** A full one-page 3x3 binder plus `filler` empty slot rows elsewhere. */
    function nearLimit(filler: number) {
      seedBinder(t.raw, 'b1', 1, false);
      for (let s = 0; s < 9; s++) fillSlot(t.raw, slotId('b1', 0, s), 'c3', 'normal');
      seedBinder(t.raw, 'filler', 0, false);
      t.raw.prepare("INSERT INTO pages (id, binder_id, page_index) VALUES ('fp', 'filler', 0)").run();
      t.raw.exec(`
        WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i + 1 < ${filler})
        INSERT INTO slots (id, page_id, slot_index) SELECT 'f' || i, 'fp', i FROM n;`);
    }
    const slotCount = () => Number((t.raw.prepare('SELECT count(*) AS n FROM slots').get() as { n: number }).n);

    it('allows an import that lands exactly on the slot-row limit', () => {
      nearLimit(MAX_GROWN_SLOT_ROWS - 18);
      const result = applyImport(t.db, 'b1', [matched('c1', 'normal', 1)]);
      expect(result.pagesAdded).toBe(1);
      expect(slotCount()).toBe(MAX_GROWN_SLOT_ROWS);
    });

    it('refuses an import one page-row over the limit with a user-facing error and writes nothing', () => {
      nearLimit(MAX_GROWN_SLOT_ROWS - 17);
      expect(() => applyImport(t.db, 'b1', [matched('c1', 'normal', 2)])).toThrow(UserFacingError);
      expect(slotCount()).toBe(MAX_GROWN_SLOT_ROWS - 17 + 9);
      expect(collectionRows(t.raw)).toEqual([]);
    });

    it('allows a no-growth import even when the database is already over the limit', () => {
      nearLimit(MAX_GROWN_SLOT_ROWS);
      fillSlot(t.raw, slotId('b1', 0, 8), null, null);
      expect(applyImport(t.db, 'b1', [matched('c1', 'normal', 1)]).pocketsFilled).toBe(1);
    });
  });
});

describe('template slots', () => {
  const card = (id: string) => t.db.select().from(cards).where(eq(cards.id, id)).all()[0];
  beforeEach(() => {
    clearCatalogueCache();
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    seedCatalogue(
      t.raw,
      [{ id: 's1', releaseDate: '2026-01-01' }],
      [{ id: 's1-001', setId: 's1', number: '001', name: 'One', variants: ['normal', 'holofoil'] }],
    );
  });
  // Master set: its pockets carry the variant, so the print really sits in a template slot.
  const createMasterTemplate = () =>
    createTemplateBinder(t.db, {
      name: 'Master',
      layout: '3x3',
      scope: { type: 'set', setId: 's1', mode: 'master' },
    });

  it('a print in a template pocket does not make the placed copy a spare', async () => {
    const templateId = await createMasterTemplate();
    expect(
      binderPockets(t.raw, templateId).some((p) => p.card_id === 's1-001' && p.variant === 'normal'),
    ).toBe(true);
    seedBinder(t.raw, 'b1', 1, false);
    placeIntoSlot(t.db, 'b1', slotId('b1', 0, 0), card('s1-001'), 'normal');
    expect(collectionRows(t.raw)).toEqual([{ card_id: 's1-001', variant: 'normal', has_spares: 0 }]);
  });

  it('a print in another collection binder still makes the placed copy a spare', async () => {
    await createMasterTemplate();
    seedBinder(t.raw, 'b1', 1, false);
    seedBinder(t.raw, 'b2', 1, false);
    placeIntoSlot(t.db, 'b1', slotId('b1', 0, 0), card('s1-001'), 'normal');
    placeIntoSlot(t.db, 'b2', slotId('b2', 0, 0), card('s1-001'), 'normal');
    expect(collectionRows(t.raw)).toEqual([{ card_id: 's1-001', variant: 'normal', has_spares: 1 }]);
  });

  it('a manual variant used only by a template pocket is not in use', async () => {
    t.raw.prepare("UPDATE cards SET manual_variants = ? WHERE id = 's1-001'").run(JSON.stringify(['holofoil']));
    await createMasterTemplate();
    const sources = loadVariantSources(t.db, ['s1-001']).get('s1-001');
    expect(sources?.inUse).not.toContain('holofoil');
  });
});

describe('applyImportOwnedOnly', () => {
  const matchedRow = (cardId: string, variant: string, quantity: number, line: number): MatchedImportRow => ({
    row: {
      line,
      name: null,
      setCode: null,
      setName: null,
      number: null,
      quantity,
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

  it('marks prints owned, spares for repeats, and places nothing', () => {
    seedBinder(t.raw, 'b1', 1, false);
    const pocketsBefore = binderPockets(t.raw, 'b1');
    const result = applyImportOwnedOnly(t.db, [
      matchedRow('c1', 'normal', 1, 2),
      matchedRow('c1', 'normal', 1, 3),
      matchedRow('c2', 'holofoil', 1, 4),
    ]);
    expect(result).toEqual({ cardsMarked: 2, sparesMarked: 1 });
    expect(collectionRows(t.raw)).toEqual([
      { card_id: 'c1', variant: 'normal', has_spares: 1 },
      { card_id: 'c2', variant: 'holofoil', has_spares: 0 },
    ]);
    expect(binderPockets(t.raw, 'b1')).toEqual(pocketsBefore);
  });

  it('never clears spares on an already-owned card', () => {
    own(t.raw, 'c1', 'normal', true);
    applyImportOwnedOnly(t.db, [matchedRow('c1', 'normal', 1, 2)]);
    expect(collectionRows(t.raw)).toEqual([{ card_id: 'c1', variant: 'normal', has_spares: 1 }]);
  });
});
