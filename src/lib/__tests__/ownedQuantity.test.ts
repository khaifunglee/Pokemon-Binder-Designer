import { planOwnedAdds, planOwnedAdjust } from '../ownedQuantity';

describe('planOwnedAdjust', () => {
  it('adds and removes one copy', () => {
    expect(planOwnedAdjust(3, 1)).toEqual({ next: 4, atLimit: false });
    expect(planOwnedAdjust(3, -1)).toEqual({ next: 2, atLimit: false });
  });

  it('removes the row at zero', () => {
    expect(planOwnedAdjust(1, -1)).toEqual({ next: null, atLimit: false });
    expect(planOwnedAdjust(0, -1)).toEqual({ next: null, atLimit: false });
  });

  it('reaches 999 from 998', () => {
    expect(planOwnedAdjust(998, 1)).toEqual({ next: 999, atLimit: false });
  });

  it('does not go past 999 and says the limit is reached', () => {
    expect(planOwnedAdjust(999, 1)).toEqual({ next: 999, atLimit: true });
    // A count stored before the cap is shown capped, never higher.
    expect(planOwnedAdjust(1200, 1)).toEqual({ next: 999, atLimit: true });
  });

  it('can still go down from 999', () => {
    expect(planOwnedAdjust(999, -1)).toEqual({ next: 998, atLimit: false });
  });
});

describe('planOwnedAdds', () => {
  const key = (cardId: string, variant: string) => `${cardId}::${variant}`;

  it('adds to existing counts and inserts new ones', () => {
    const plan = planOwnedAdds(new Map([[key('a', 'normal'), 2]]), [
      { cardId: 'a', variant: 'normal', quantity: 3 },
      { cardId: 'b', variant: 'holofoil', quantity: 1 },
    ]);
    expect(plan).toEqual({
      rows: [
        { cardId: 'a', variant: 'normal', quantityOwned: 5 },
        { cardId: 'b', variant: 'holofoil', quantityOwned: 1 },
      ],
      cappedCount: 0,
    });
  });

  it('merges entries for the same card and variant before capping, counting the row once', () => {
    const plan = planOwnedAdds(new Map(), [
      { cardId: 'a', variant: 'normal', quantity: 999 },
      { cardId: 'a', variant: 'normal', quantity: 501 },
      { cardId: 'a', variant: 'holofoil', quantity: 999 },
    ]);
    expect(plan).toEqual({
      rows: [
        { cardId: 'a', variant: 'normal', quantityOwned: 999 },
        { cardId: 'a', variant: 'holofoil', quantityOwned: 999 },
      ],
      cappedCount: 1,
    });
  });

  it('counts a row capped by what was already owned', () => {
    const plan = planOwnedAdds(new Map([[key('a', 'normal'), 990]]), [
      { cardId: 'a', variant: 'normal', quantity: 10 },
      { cardId: 'b', variant: 'normal', quantity: 999 },
    ]);
    expect(plan.rows[0]).toEqual({ cardId: 'a', variant: 'normal', quantityOwned: 999 });
    expect(plan.cappedCount).toBe(1);
  });
});
