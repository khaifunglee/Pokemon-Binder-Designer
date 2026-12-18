import type { ImportRow } from '../../lib/import/types';
import { applyImport, type MatchedImportRow } from '../importService';
import { swapSlotContents } from '../slots';
import { stackVariants } from '../stackingService';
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

/**
 * Multi-step writes must be all-or-nothing: an async transaction callback is
 * not atomic on expo-sqlite, so these run one synchronous transaction each.
 * Failures are injected inside SQLite with a RAISE(ABORT) trigger on a write
 * that happens after earlier writes in the same call, so a non-atomic path
 * would leave those earlier writes behind.
 */

let t: TestDb;
beforeEach(() => {
  t = openTestDb();
  seedCards(t.raw, [
    { id: 'c1', variants: ['normal', 'holofoil', 'reverseHolofoil'] },
    { id: 'c2', variants: ['holofoil'] },
  ]);
});
afterEach(() => t.close());

const slotId = (binder: string, page: number, slot: number) => `${binder}-p${page}-s${slot}`;

function failOn(triggerSql: string): void {
  t.raw.exec(triggerSql);
}

const binderStacking = (binderId: string) =>
  Number(
    (t.raw.prepare('SELECT variant_stacking AS v FROM binders WHERE id = ?').get(binderId) as { v: number }).v,
  );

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

describe('atomic multi-step writes', () => {
  it('applyImport rolls back pockets when the collection write fails', () => {
    seedBinder(t.raw, 'b1', 1, false);
    const before = binderPockets(t.raw, 'b1');
    // The pocket update runs first; the collection upsert after it fails.
    failOn(
      `CREATE TRIGGER fail_collection BEFORE INSERT ON collection
       BEGIN SELECT RAISE(ABORT, 'injected failure'); END;`,
    );
    const row: ImportRow = {
      line: 2,
      name: null,
      setCode: null,
      setName: null,
      number: null,
      quantity: 1,
      variantHint: null,
      variantRaw: null,
      condition: null,
    };
    const matched: MatchedImportRow = {
      row,
      cardId: 'c1',
      cardName: 'c1',
      setId: 'set1',
      variant: 'normal',
      variantWarning: null,
    };

    expect(() => applyImport(t.db, 'b1', [matched])).toThrow(/injected failure/);
    expect(binderPockets(t.raw, 'b1')).toEqual(before);
    expect(collectionRows(t.raw)).toEqual([]);
  });

  it('swapSlotContents leaves both pockets unchanged when the second update fails', () => {
    seedBinder(t.raw, 'b1', 1, false);
    const a = slotId('b1', 0, 0);
    const b = slotId('b1', 0, 1);
    fillSlot(t.raw, a, 'c1', 'normal');
    fillSlot(t.raw, b, 'c2', 'holofoil');
    const before = binderPockets(t.raw, 'b1');
    failOn(
      `CREATE TRIGGER fail_second_swap BEFORE UPDATE ON slots WHEN OLD.id = '${b}'
       BEGIN SELECT RAISE(ABORT, 'injected failure'); END;`,
    );

    expect(() => swapSlotContents(t.db, slotVm(a), slotVm(b))).toThrow(/injected failure/);
    expect(binderPockets(t.raw, 'b1')).toEqual(before);
  });

  it('stackVariants rolls back the setting, ownership and earlier merges when a later merge fails', () => {
    seedBinder(t.raw, 'b1', 1, false);
    fillSlot(t.raw, slotId('b1', 0, 0), 'c1', 'normal');
    fillSlot(t.raw, slotId('b1', 0, 1), 'c1', 'holofoil');
    fillSlot(t.raw, slotId('b1', 0, 2), 'c1', 'reverseHolofoil');
    own(t.raw, 'c1', 'normal');
    const pocketsBefore = binderPockets(t.raw, 'b1');
    const collectionBefore = collectionRows(t.raw);
    // Order inside stackVariants: setting, owned variants, clear s1, clear s2 (fails).
    failOn(
      `CREATE TRIGGER fail_last_merge BEFORE UPDATE ON slots
       WHEN OLD.id = '${slotId('b1', 0, 2)}' AND NEW.card_id IS NULL
       BEGIN SELECT RAISE(ABORT, 'injected failure'); END;`,
    );

    expect(() => stackVariants(t.db, 'b1')).toThrow(/injected failure/);
    expect(binderStacking('b1')).toBe(0);
    expect(binderPockets(t.raw, 'b1')).toEqual(pocketsBefore);
    expect(collectionRows(t.raw)).toEqual(collectionBefore);
  });
});
