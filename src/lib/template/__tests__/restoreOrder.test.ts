import { computeMoves } from '../../binder/diff';
import type { TemplatePocket } from '../ownership';
import type { PocketKey } from '../pockets';
import { naturalOrderFingerprint, restoreOrderPlan } from '../restoreOrder';

const cardKey = (cardId: string): PocketKey => ({ kind: 'card', cardId, variant: null });

function pocket(ordinal: number, key: PocketKey, seen: string | null = 'x'): TemplatePocket {
  return { slotId: `s${ordinal}`, ordinal, key, chaseCardId: null, seenCardId: seen };
}

const natural = [cardKey('a'), cardKey('b'), cardKey('c'), cardKey('d')];

describe('restoreOrderPlan', () => {
  it('produces no moves for an already ordered binder', () => {
    const pockets = natural.map((key, i) => pocket(i, key));
    const plan = restoreOrderPlan(pockets, natural);
    expect(computeMoves(plan.diffPockets, plan.targetSources)).toEqual([]);
    expect(plan.order.map((p) => p.slotId)).toEqual(['s0', 's1', 's2', 's3']);
  });

  it('shifts pockets when an appended card belongs earlier', () => {
    // 'b' was appended at the end but belongs at position 1.
    const pockets = [
      pocket(0, cardKey('a')),
      pocket(1, cardKey('c')),
      pocket(2, cardKey('d')),
      pocket(3, cardKey('b')),
    ];
    const plan = restoreOrderPlan(pockets, natural);
    expect(plan.order.map((p) => p.ordinal)).toEqual([0, 3, 1, 2]);
    expect(plan.targetSources.get(1)).toBe(3);
    const moves = computeMoves(plan.diffPockets, plan.targetSources);
    expect(moves.length).toBeGreaterThan(0);
  });

  it('puts out-of-scope pockets last in their current order', () => {
    const pockets = [
      pocket(0, cardKey('b')),
      pocket(1, cardKey('zzz')),
      pocket(2, cardKey('a')),
      pocket(3, { kind: 'none' }),
    ];
    const plan = restoreOrderPlan(pockets, natural);
    expect(plan.order.map((p) => p.ordinal)).toEqual([2, 0, 1, 3]);
  });

  it('does not treat unacknowledged pockets as sources', () => {
    const pockets = [pocket(0, cardKey('b'), null), pocket(1, cardKey('a'))];
    const plan = restoreOrderPlan(pockets, natural);
    expect(plan.diffPockets.map((p) => p.occupied)).toEqual([false, true]);
    expect([...plan.targetSources.entries()]).toEqual([[0, 1]]);
  });

  it('keeps the first of duplicate keys in place and sends later ones to the end', () => {
    const pockets = [
      pocket(0, cardKey('b')),
      pocket(1, cardKey('a')),
      pocket(2, cardKey('b')),
    ];
    const plan = restoreOrderPlan(pockets, natural);
    expect(plan.order.map((p) => p.ordinal)).toEqual([1, 0, 2]);
  });

  it('keeps output length equal to input length', () => {
    const pockets = [pocket(0, { kind: 'none' }), pocket(1, cardKey('d')), pocket(2, cardKey('q'))];
    const plan = restoreOrderPlan(pockets, natural);
    expect(plan.order).toHaveLength(3);
    expect(plan.diffPockets).toHaveLength(3);
  });
});

describe('naturalOrderFingerprint', () => {
  it('is the same for the same order and differs when the order changes', () => {
    const swapped = [natural[1], natural[0], natural[2], natural[3]];
    expect(naturalOrderFingerprint(natural)).toBe(naturalOrderFingerprint([...natural]));
    expect(naturalOrderFingerprint(swapped)).not.toBe(naturalOrderFingerprint(natural));
  });
});
