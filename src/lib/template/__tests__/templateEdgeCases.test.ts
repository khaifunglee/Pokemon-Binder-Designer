import { computeMoves, type DiffStep } from '../../binder/diff';
import { desiredCardId, ownedLookupFrom, pendingEntries, type TemplatePocket } from '../ownership';
import { missingPocketKeys, outOfScopeIndexes, type PocketKey } from '../pockets';
import { restoreOrderPlan } from '../restoreOrder';
import type { SpeciesIndex } from '../species';

const cardKey = (cardId: string): PocketKey => ({ kind: 'card', cardId, variant: null });

function pocket(overrides: Partial<TemplatePocket> & { ordinal: number }): TemplatePocket {
  return {
    slotId: `s${overrides.ordinal}`,
    key: { kind: 'none' },
    chaseCardId: null,
    seenCardId: null,
    ...overrides,
  };
}

/** Plays the physical moves on an array of "what is sleeved in each pocket". */
function applyMoves(contents: (string | null)[], steps: DiffStep[]): (string | null)[] {
  const result = [...contents];
  for (const step of steps) {
    if (step.kind === 'place') {
      result[step.to] = result[step.from];
      result[step.from] = null;
    } else {
      const moved = step.ring.map((ordinal) => result[ordinal]);
      step.ring.forEach((_, i) => {
        result[step.ring[(i + 1) % step.ring.length]] = moved[i];
      });
    }
  }
  return result;
}

function expectedContents(order: TemplatePocket[]): (string | null)[] {
  return order.map((p) => p.seenCardId);
}

const natural = [cardKey('a'), cardKey('b'), cardKey('c'), cardKey('d')];

describe('restoreOrderPlan applied to a binder', () => {
  function playPlan(pockets: TemplatePocket[]) {
    const plan = restoreOrderPlan(pockets, natural);
    const steps = computeMoves(plan.diffPockets, plan.targetSources);
    const start = pockets.map((p) => p.seenCardId);
    return { plan, steps, result: applyMoves(start, steps) };
  }

  it('ends in the planned order when every pocket is occupied', () => {
    const keys = ['c', 'a', 'd', 'b'];
    const pockets = keys.map((k, i) => pocket({ ordinal: i, key: cardKey(k), seenCardId: `card-${k}` }));
    const { plan, result } = playPlan(pockets);
    expect(result).toEqual(expectedContents(plan.order));
    expect(result).toEqual(['card-a', 'card-b', 'card-c', 'card-d']);
  });

  it('ends in the planned order with empty pockets mixed in', () => {
    const pockets = [
      pocket({ ordinal: 0, key: cardKey('d'), seenCardId: 'card-d' }),
      pocket({ ordinal: 1, key: cardKey('b'), seenCardId: null }),
      pocket({ ordinal: 2, key: cardKey('a'), seenCardId: 'card-a' }),
      pocket({ ordinal: 3, key: cardKey('c'), seenCardId: 'card-c' }),
    ];
    const { plan, result } = playPlan(pockets);
    expect(result).toEqual(expectedContents(plan.order));
  });

  it('resolves a pure swap cycle with a swapCycle step', () => {
    const pockets = [
      pocket({ ordinal: 0, key: cardKey('b'), seenCardId: 'card-b' }),
      pocket({ ordinal: 1, key: cardKey('a'), seenCardId: 'card-a' }),
    ];
    const { plan, steps, result } = playPlan(pockets);
    expect(steps.some((s) => s.kind === 'swapCycle')).toBe(true);
    expect(result).toEqual(expectedContents(plan.order));
    expect(result).toEqual(['card-a', 'card-b']);
  });

  it('plans nothing for a binder where nothing is acknowledged', () => {
    const pockets = [
      pocket({ ordinal: 0, key: cardKey('b') }),
      pocket({ ordinal: 1, key: cardKey('a') }),
    ];
    const plan = restoreOrderPlan(pockets, natural);
    expect(computeMoves(plan.diffPockets, plan.targetSources)).toEqual([]);
    expect(plan.targetSources.size).toBe(0);
  });

  it('uses every occupied pocket as a source exactly once even with duplicate keys', () => {
    const pockets = [
      pocket({ ordinal: 0, key: cardKey('b'), seenCardId: 'x0' }),
      pocket({ ordinal: 1, key: cardKey('b'), seenCardId: 'x1' }),
      pocket({ ordinal: 2, key: cardKey('a'), seenCardId: null }),
      pocket({ ordinal: 3, key: cardKey('b'), seenCardId: 'x3' }),
    ];
    const plan = restoreOrderPlan(pockets, natural);
    const sources = [...plan.targetSources.values()].sort();
    expect(sources).toEqual([0, 1, 3]);
    const { result } = { result: applyMoves(pockets.map((p) => p.seenCardId), computeMoves(plan.diffPockets, plan.targetSources)) };
    expect(result).toEqual(expectedContents(plan.order));
  });
});

describe('ownership edge cases', () => {
  const species: SpeciesIndex = {
    nameByDex: new Map(),
    cardIdsByDex: new Map([[25, ['pika-1']]]),
  };

  it('wants nothing for a dex pocket whose dex has no species entry', () => {
    const owned = ownedLookupFrom([{ cardId: 'pika-1', variant: 'normal' }]);
    const p = pocket({ ordinal: 0, key: { kind: 'dex', dex: 999 } });
    expect(desiredCardId(p, owned, species)).toBeNull();
  });

  it('puts in an owned chase card when nothing was acknowledged yet (not a swap)', () => {
    const owned = ownedLookupFrom([{ cardId: 'chase-1', variant: 'normal' }]);
    const p = pocket({ ordinal: 0, key: { kind: 'dex', dex: 25 }, chaseCardId: 'chase-1', seenCardId: null });
    expect(pendingEntries([p], owned, species)).toEqual([
      { kind: 'putIn', slotId: 's0', ordinal: 0, cardId: 'chase-1' },
    ]);
  });
});

describe('pockets edge cases', () => {
  it('lists a natural key once as covered when the existing keys contain it twice', () => {
    const existing = [cardKey('a'), cardKey('a')];
    expect(missingPocketKeys(existing, [cardKey('a'), cardKey('b')])).toEqual([cardKey('b')]);
  });

  it('does not let an existing none key cover a natural key', () => {
    const natural2 = [cardKey('a')];
    expect(missingPocketKeys([{ kind: 'none' }], natural2)).toEqual(natural2);
  });

  it('flags a none key as out of scope', () => {
    expect([...outOfScopeIndexes([{ kind: 'none' }, cardKey('a')], [cardKey('a')])]).toEqual([0]);
  });
});
