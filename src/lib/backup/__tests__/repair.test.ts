import { isEmptyRepairPlan, planRepair, repairMessage } from '../repair';
import type { RepairBinderSlots, RepairSlot } from '../repair';

function slot(
  slotId: string,
  pageIndex: number,
  slotIndex: number,
  cardId: string | null,
  quantity = 1,
): RepairSlot {
  return {
    slotId,
    pageIndex,
    slotIndex,
    cardId,
    variant: cardId === null ? null : 'normal',
    quantity,
    condition: null,
  };
}

function binderSlots(slots: RepairSlot[], slotsPerPage = 4): RepairBinderSlots {
  return { binderId: 'b1', slotsPerPage, slots };
}

const EMPTY_INPUT = { binderNames: [], binderSlots: [], collection: [] };

describe('planRepair', () => {
  it('returns an empty plan for clean data', () => {
    const plan = planRepair({
      binderNames: [{ id: 'b1', name: 'Main 🔥' }],
      binderSlots: [binderSlots([slot('s1', 0, 0, 'a', 999), slot('s2', 0, 1, null)])],
      collection: [{ cardId: 'a', variant: 'normal', quantityOwned: 999 }],
    });
    expect(isEmptyRepairPlan(plan)).toBe(true);
    expect(plan.pocketsSplit).toBe(0);
  });

  it('caps a pocket at 999 and puts the overflow in the next empty pockets after it', () => {
    const plan = planRepair({
      ...EMPTY_INPUT,
      binderSlots: [
        binderSlots([
          slot('s0', 0, 0, null),
          slot('s1', 0, 1, 'a', 1500),
          slot('s2', 0, 2, 'b'),
          slot('s3', 0, 3, null),
        ]),
      ],
    });
    expect(plan.slotQuantities).toEqual([{ slotId: 's1', quantity: 999 }]);
    // s0 is before the source pocket, so it is not used.
    expect(plan.fills).toEqual([
      { slotId: 's3', cardId: 'a', variant: 'normal', quantity: 501, condition: null },
    ]);
    expect(plan.newPages).toEqual([]);
    expect(plan.pocketsSplit).toBe(1);
  });

  it('sorts slots by page and pocket before placing', () => {
    const plan = planRepair({
      ...EMPTY_INPUT,
      binderSlots: [
        binderSlots([slot('late', 1, 0, null), slot('early', 0, 1, null), slot('src', 0, 0, 'a', 1000)]),
      ],
    });
    expect(plan.fills.map((f) => f.slotId)).toEqual(['early']);
  });

  it('splits a large overflow into pockets of at most 999 and adds pages when it runs out of room', () => {
    const plan = planRepair({
      ...EMPTY_INPUT,
      binderSlots: [
        binderSlots(
          [slot('s0', 0, 0, 'a', 5000), slot('s1', 0, 1, null), slot('s2', 0, 2, 'b'), slot('s3', 0, 3, 'c')],
          2,
        ),
      ],
    });
    // 5000 = 999 kept + 999 + 999 + 999 + 999 + 5 overflow.
    expect(plan.slotQuantities).toEqual([{ slotId: 's0', quantity: 999 }]);
    expect(plan.fills).toEqual([
      { slotId: 's1', cardId: 'a', variant: 'normal', quantity: 999, condition: null },
    ]);
    expect(plan.newPages).toEqual([
      {
        binderId: 'b1',
        pageCount: 2,
        fills: [
          { pageOffset: 0, slotIndex: 0, cardId: 'a', variant: 'normal', quantity: 999, condition: null },
          { pageOffset: 0, slotIndex: 1, cardId: 'a', variant: 'normal', quantity: 999, condition: null },
          { pageOffset: 1, slotIndex: 0, cardId: 'a', variant: 'normal', quantity: 999, condition: null },
          { pageOffset: 1, slotIndex: 1, cardId: 'a', variant: 'normal', quantity: 5, condition: null },
        ],
      },
    ]);
    const placed =
      plan.slotQuantities[0].quantity +
      plan.fills.reduce((sum, f) => sum + f.quantity, 0) +
      plan.newPages[0].fills.reduce((sum, f) => sum + f.quantity, 0);
    expect(placed).toBe(5000);
  });

  it('keeps variant and condition on the overflow pockets', () => {
    const source: RepairSlot = { ...slot('s0', 0, 0, 'a', 1001), variant: 'holofoil', condition: 'NM' };
    const plan = planRepair({ ...EMPTY_INPUT, binderSlots: [binderSlots([source, slot('s1', 0, 1, null)])] });
    expect(plan.fills).toEqual([
      { slotId: 's1', cardId: 'a', variant: 'holofoil', quantity: 2, condition: 'NM' },
    ]);
  });

  it('does not reuse a pocket for two sources and shares the new pages', () => {
    const plan = planRepair({
      ...EMPTY_INPUT,
      binderSlots: [
        binderSlots(
          [slot('s0', 0, 0, 'a', 1000), slot('s1', 0, 1, 'b', 1003), slot('s2', 0, 2, null)],
          3,
        ),
      ],
    });
    expect(plan.fills).toEqual([
      { slotId: 's2', cardId: 'a', variant: 'normal', quantity: 1, condition: null },
    ]);
    expect(plan.newPages).toEqual([
      {
        binderId: 'b1',
        pageCount: 1,
        fills: [{ pageOffset: 0, slotIndex: 0, cardId: 'b', variant: 'normal', quantity: 4, condition: null }],
      },
    ]);
    expect(plan.pocketsSplit).toBe(2);
  });

  it('caps collection counts over 999 without splitting them', () => {
    const plan = planRepair({
      ...EMPTY_INPUT,
      collection: [
        { cardId: 'a', variant: 'normal', quantityOwned: 999 },
        { cardId: 'b', variant: 'holofoil', quantityOwned: 1000 },
        { cardId: 'c', variant: 'normal', quantityOwned: 9_007_199_254_740_991 },
      ],
    });
    expect(plan.collectionCaps).toEqual([
      { cardId: 'b', variant: 'holofoil' },
      { cardId: 'c', variant: 'normal' },
    ]);
  });

  it('cleans binder names with hidden characters, and names an emptied one Binder', () => {
    const plan = planRepair({
      ...EMPTY_INPUT,
      binderNames: [
        { id: 'ok', name: '  Spaces are fine  ' },
        { id: 'bidi', name: 'abc‮gpj.exe' },
        { id: 'nl', name: ' Line\nbreak ' },
        { id: 'only', name: '\u0000‮\u0007' },
      ],
    });
    expect(plan.renames).toEqual([
      { binderId: 'bidi', name: 'abcgpj.exe' },
      { binderId: 'nl', name: 'Linebreak' },
      { binderId: 'only', name: 'Binder' },
    ]);
  });

  it('is idempotent: applying the plan gives data that needs no repair', () => {
    const input = {
      binderNames: [{ id: 'b1', name: 'Bad\u0007' }],
      binderSlots: [binderSlots([slot('s0', 0, 0, 'a', 2500), slot('s1', 0, 1, null)])],
      collection: [{ cardId: 'a', variant: 'normal', quantityOwned: 2500 }],
    };
    const plan = planRepair(input);

    const capped = new Map(plan.slotQuantities.map((u) => [u.slotId, u.quantity]));
    const filled = new Map(plan.fills.map((f) => [f.slotId, f]));
    const repairedSlots: RepairSlot[] = input.binderSlots[0].slots.map((s) => {
      const fill = filled.get(s.slotId);
      if (fill) return { ...s, ...fill };
      return { ...s, quantity: capped.get(s.slotId) ?? s.quantity };
    });
    for (const page of plan.newPages) {
      for (const f of page.fills) {
        repairedSlots.push({ slotId: `new-${f.pageOffset}-${f.slotIndex}`, pageIndex: 1 + f.pageOffset, ...f });
      }
    }
    const renamed = new Map(plan.renames.map((r) => [r.binderId, r.name]));

    const again = planRepair({
      binderNames: input.binderNames.map((b) => ({ ...b, name: renamed.get(b.id) ?? b.name })),
      binderSlots: [binderSlots(repairedSlots)],
      collection: input.collection.map((c) => ({ ...c, quantityOwned: Math.min(c.quantityOwned, 999) })),
    });
    expect(isEmptyRepairPlan(again)).toBe(true);
  });
});

describe('repairMessage', () => {
  it('is null when nothing was repaired', () => {
    expect(repairMessage({ pocketsSplit: 0, ownedCapped: 0, namesCleaned: 0 })).toBeNull();
  });

  it('lists every part', () => {
    expect(repairMessage({ pocketsSplit: 2, ownedCapped: 3, namesCleaned: 1 })).toBe(
      "Some data was adjusted to fit the app's limits: 2 pockets over 999 copies were split, 3 owned counts were capped at 999, 1 binder name had hidden characters removed.",
    );
  });

  it('omits zero parts', () => {
    expect(repairMessage({ pocketsSplit: 0, ownedCapped: 4, namesCleaned: 0 })).toBe(
      "Some data was adjusted to fit the app's limits: 4 owned counts were capped at 999.",
    );
    expect(repairMessage({ pocketsSplit: 1, ownedCapped: 0, namesCleaned: 2 })).toBe(
      "Some data was adjusted to fit the app's limits: 1 pocket over 999 copies was split, 2 binder names had hidden characters removed.",
    );
  });

  it('uses singular wording for counts of one', () => {
    expect(repairMessage({ pocketsSplit: 1, ownedCapped: 1, namesCleaned: 1 })).toBe(
      "Some data was adjusted to fit the app's limits: 1 pocket over 999 copies was split, 1 owned count was capped at 999, 1 binder name had hidden characters removed.",
    );
  });
});
