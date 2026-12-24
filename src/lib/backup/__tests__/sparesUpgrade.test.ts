import * as stacking from '../../binder/stacking';
import type { BackupData } from '../format';
import { upgradeToSpares } from '../sparesUpgrade';

function v6Fixture(): BackupData {
  return {
    binders: [
      { id: 'b1', name: 'Ka‮nto', variant_stacking: 1 },
      { id: 'b2', name: 'Johto', variant_stacking: 0 },
    ],
    pages: [
      { id: 'p1', binder_id: 'b1', page_index: 0 },
      { id: 'p2', binder_id: 'b2', page_index: 0 },
    ],
    slots: [
      { id: 's1', page_id: 'p1', slot_index: 0, card_id: 'c1', variant: 'normal', quantity: 5000, condition: null },
      { id: 's2', page_id: 'p1', slot_index: 1, card_id: 'c1', variant: 'reverseHolofoil', quantity: 1, condition: 'NM' },
      { id: 's3', page_id: 'p1', slot_index: 2, card_id: 'c2', variant: null, quantity: 3, condition: null },
      { id: 's4', page_id: 'p2', slot_index: 0, card_id: 'c1', variant: 'reverseHolofoil', quantity: 2, condition: null },
    ],
    collection: [
      { card_id: 'c1', variant: 'normal', quantity_owned: 1 },
      { card_id: 'c3', variant: 'holofoil', quantity_owned: 7 },
    ],
    manualVariants: [],
    colourOverrides: [],
    settings: {},
  };
}

describe('upgradeToSpares', () => {
  const before = v6Fixture();
  const input = v6Fixture();
  const result = upgradeToSpares(input);

  it('turns owned counts into owned + has_spares', () => {
    const sorted = [...result.collection].sort((a, b) =>
      `${a.card_id}${a.variant}`.localeCompare(`${b.card_id}${b.variant}`),
    );
    expect(sorted).toEqual([
      { card_id: 'c1', variant: 'normal', quantity_owned: 1, has_spares: 1 },
      { card_id: 'c1', variant: 'reverseHolofoil', quantity_owned: 1, has_spares: 1 },
      { card_id: 'c3', variant: 'holofoil', quantity_owned: 1, has_spares: 1 },
    ]);
  });

  it('clears the merged pocket, keeps the rest, and sets every quantity to 1', () => {
    const byId = new Map(result.slots.map((s) => [s.id, s]));
    expect(byId.get('s2')).toMatchObject({ card_id: null, variant: null, condition: null });
    expect(byId.get('s1')).toMatchObject({ card_id: 'c1', variant: 'normal' });
    expect(byId.get('s3')).toMatchObject({ card_id: 'c2', variant: null });
    expect(byId.get('s4')).toMatchObject({ card_id: 'c1', variant: 'reverseHolofoil' });
    expect(result.slots.every((s) => s.quantity === 1)).toBe(true);
  });

  it('cleans binder names', () => {
    expect(result.binders.find((b) => b.id === 'b1')?.name).toBe('Kanto');
    expect(result.binders.find((b) => b.id === 'b2')?.name).toBe('Johto');
  });

  it('does not mutate its input', () => {
    expect(input).toEqual(before);
  });

  it('adds merged-away variants as owned without spares when they were missing', () => {
    const data = v6Fixture();
    data.slots = data.slots.filter((s) => s.id !== 's4');
    const out = upgradeToSpares(data);
    expect(out.collection).toContainEqual({
      card_id: 'c1',
      variant: 'reverseHolofoil',
      quantity_owned: 1,
      has_spares: 0,
    });
  });

  function twoPageStackingFixture(stackingValue: unknown): BackupData {
    return {
      binders: [{ id: 'b1', name: 'Kanto', variant_stacking: stackingValue as number }],
      // Higher page_index is listed first on purpose: ordering must come from page_index, not array order.
      pages: [
        { id: 'p-late', binder_id: 'b1', page_index: 1 },
        { id: 'p-early', binder_id: 'b1', page_index: 0 },
      ],
      slots: [
        { id: 'late', page_id: 'p-late', slot_index: 0, card_id: 'c1', variant: 'reverseHolofoil', quantity: 1, condition: null },
        { id: 'early', page_id: 'p-early', slot_index: 0, card_id: 'c1', variant: 'normal', quantity: 1, condition: null },
      ],
      collection: [],
      manualVariants: [],
      colourOverrides: [],
      settings: {},
    };
  }

  it('picks the keeper by page_index, not by array order', () => {
    const out = upgradeToSpares(twoPageStackingFixture(1));
    const byId = new Map(out.slots.map((s) => [s.id, s]));
    expect(byId.get('early')).toMatchObject({ card_id: 'c1', variant: 'normal' });
    expect(byId.get('late')).toMatchObject({ card_id: null, variant: null });
    expect(out.collection).toContainEqual({
      card_id: 'c1',
      variant: 'reverseHolofoil',
      quantity_owned: 1,
      has_spares: 0,
    });
  });

  it('treats variant_stacking true (boolean) as on', () => {
    const out = upgradeToSpares(twoPageStackingFixture(true));
    expect(out.slots.find((s) => s.id === 'late')).toMatchObject({ card_id: null });
  });
});

describe('upgradeToSpares with a crafted file', () => {
  it('stacks each binder id once, however often the file repeats it', () => {
    const data = v6Fixture();
    data.binders = Array.from({ length: 50 }, () => ({ ...data.binders[0] }));
    const planStackOn = jest.spyOn(stacking, 'planStackOn');

    upgradeToSpares(data);

    expect(planStackOn).toHaveBeenCalledTimes(1);
    planStackOn.mockRestore();
  });
});
