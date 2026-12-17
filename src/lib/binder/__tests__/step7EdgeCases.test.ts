import { RARITY_LADDER, rarityBucket, rarityRank } from '../rarity';
import { pageMoves } from '../pageMoves';
import { buildPreview, pendingColourNote } from '../preview';
import { targetsFromSequence, assertPlanKeepsEveryCard } from '../organize';
import type { OrganizePlan, OrganizeSlot, PocketContents } from '../organize';
import type { SortableEntry } from '../sort';

const pocket = (cardId: string): PocketContents => ({ cardId, variant: 'normal', condition: null });

/** Builds the plan fields pageMoves and buildPreview read, from card ids and a source map. */
function planOf(
  slotsPerPage: number,
  current: (string | null)[],
  targetSource: (number | null)[],
  extra: Partial<OrganizePlan> = {},
): OrganizePlan {
  const currentPockets = current.map((id) => (id === null ? null : pocket(id)));
  const target = targetSource.map((source) => (source === null ? null : currentPockets[source]));
  const movedCount = targetSource.filter((source, ordinal) => source !== null && source !== ordinal).length;
  return {
    binderId: 'b',
    strategy: 'master-set',
    groupOrder: null,
    fingerprint: 'fp',
    slotsPerPage,
    pagesToAdd: Math.max(0, Math.ceil((target.length - current.length) / slotsPerPage)),
    current: currentPockets,
    target,
    targetSource,
    groups: [],
    movedCount,
    pendingColourCount: 0,
    ...extra,
  };
}

const ids = (count: number, prefix = 'c') => Array.from({ length: count }, (_, i) => `${prefix}${i}`);

describe('rarity edge cases', () => {
  it.each(['RARE HOLO', 'Rare Holo', 'rare holo', '  rare holo  ', 'rArE hOlO'])(
    'reads %j as the rare holo step',
    (spelling) => {
      expect(rarityRank(spelling)).toBe(rarityRank('rare holo'));
      expect(rarityBucket(spelling)).toBe(1);
    },
  );

  it.each(['', '   ', 'Mythic', 'Rare Holo Lv.Z', 'rare holo', '0', '__proto__', 'constructor', 'toString'])(
    'puts the unknown rarity %j after every known one, in the last bucket',
    (unknown) => {
      expect(rarityRank(unknown)).toBe(RARITY_LADDER.length);
      expect(rarityBucket(unknown)).toBe(7);
    },
  );

  it('ranks null after unknown, and both in the last bucket', () => {
    expect(rarityRank(null)).toBeGreaterThan(rarityRank('Mythic'));
    expect(rarityBucket(null)).toBe(rarityBucket('Mythic'));
  });

  it('gives a rarity the same bucket whatever its case', () => {
    for (const step of RARITY_LADDER) {
      expect(rarityBucket(step.name.toUpperCase())).toBe(step.bucket);
      expect(rarityRank(step.name.toUpperCase())).toBe(rarityRank(step.name));
    }
  });
});

describe('pageMoves on other layouts', () => {
  it('rotates a full 2x2 page where every card moves, with one slide each', () => {
    const plan = planOf(4, ids(4), [3, 0, 1, 2]);
    const moves = pageMoves(plan, 0);
    expect(moves).toHaveLength(4);
    expect(moves.every((m) => m.from !== null && m.to !== null && m.from !== m.to)).toBe(true);
    expect(moves.map((m) => [m.from, m.to])).toEqual([
      [3, 0],
      [0, 1],
      [1, 2],
      [2, 3],
    ]);
  });

  it('reverses a full 4x4 page so all 16 cards slide and none arrive or leave', () => {
    const reverse = Array.from({ length: 16 }, (_, i) => 15 - i);
    const moves = pageMoves(planOf(16, ids(16), reverse), 0);
    expect(moves).toHaveLength(16);
    expect(new Set(moves.map((m) => m.cardId)).size).toBe(16);
    expect(moves.every((m) => m.from !== null && m.to !== null)).toBe(true);
  });

  it('swaps two whole 2x2 pages: each page sees four arrivals and four departures', () => {
    const plan = planOf(4, ids(8), [4, 5, 6, 7, 0, 1, 2, 3]);
    for (const pageIndex of [0, 1]) {
      const moves = pageMoves(plan, pageIndex);
      expect(moves.filter((m) => m.from === null)).toHaveLength(4);
      expect(moves.filter((m) => m.to === null)).toHaveLength(4);
      expect(moves).toHaveLength(8);
    }
  });

  it('shows the added last page only arrivals, and the page they came from only departures for them', () => {
    // Page 0 holds four cards; the re-sort pushes the last two to a new page.
    const plan = planOf(4, ids(4), [0, 1, null, null, 2, 3, null, null]);
    expect(pageMoves(plan, 1).map((m) => [m.from, m.to, m.cardId])).toEqual([
      [null, 0, 'c2'],
      [null, 1, 'c3'],
    ]);
    expect(pageMoves(plan, 0).map((m) => [m.from, m.to, m.cardId])).toEqual([
      [2, null, 'c2'],
      [3, null, 'c3'],
    ]);
  });

  it('returns nothing for a page past the end of the plan', () => {
    const plan = planOf(4, ids(4), [3, 2, 1, 0]);
    expect(pageMoves(plan, 5)).toEqual([]);
  });

  it('returns nothing for an empty plan', () => {
    expect(pageMoves(planOf(9, [], []), 0)).toEqual([]);
  });

  it('accounts for every card exactly once per side over random re-sorts of a ragged 4x4 binder', () => {
    // Deterministic pseudo-random shuffle (LCG) so a failure reproduces.
    let seed = 12345;
    const next = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    for (let round = 0; round < 25; round++) {
      const pocketCount = 48;
      const current = Array.from({ length: pocketCount }, (_, i) => (next() < 0.6 ? `c${i}` : null));
      const filled = current.map((id, i) => (id === null ? -1 : i)).filter((i) => i >= 0);
      const order = [...filled].sort(() => next() - 0.5);
      const targetSource: (number | null)[] = Array.from({ length: pocketCount }, (_, i) => (i < order.length ? order[i] : null));
      const plan = planOf(16, current, targetSource);

      let arrivals = 0;
      let departures = 0;
      let slides = 0;
      for (let page = 0; page < pocketCount / 16; page++) {
        for (const move of pageMoves(plan, page)) {
          if (move.from === null) arrivals++;
          else if (move.to === null) departures++;
          else slides++;
        }
      }
      // Every moved card is placed once; a card that crosses pages is one arrival plus one departure.
      expect(slides + arrivals).toBe(plan.movedCount);
      expect(departures).toBe(arrivals);
    }
  });
});

describe('buildPreview on other layouts', () => {
  it('flags every filled pocket as moved when every card moves on a 2x2 binder', () => {
    const plan = planOf(4, ids(4), [3, 0, 1, 2]);
    const { sections, summary } = buildPreview(plan);
    expect(summary).toBe('4 cards move');
    expect(sections[0].pages[0].after.every((p) => p.moved)).toBe(true);
  });

  it('adds a whole 4x4 page, with an all-null before of 16 and arrivals marked as moved', () => {
    // c15 moves from the last pocket of page 1 to the first pocket of the added page 2.
    const targetSource: (number | null)[] = [
      ...Array.from({ length: 15 }, (_, i): number | null => i),
      null,
      15,
      ...Array.from({ length: 15 }, (): number | null => null),
    ];
    const plan = planOf(16, ids(16), targetSource);
    expect(plan.pagesToAdd).toBe(1);

    const { sections, summary } = buildPreview(plan);
    const pages = sections.flatMap((s) => s.pages);

    expect(pages).toHaveLength(2);
    expect(pages[1].before).toEqual(Array.from({ length: 16 }, () => null));
    expect(pages[1].after[0]).toEqual({ contents: pocket('c15'), moved: true });
    expect(pages[0].after[15]).toEqual({ contents: null, moved: false });
    expect(summary).toBe('1 card moves · adds 1 page');
  });

  it('counts moved pockets the same as the plan for a plan built by targetsFromSequence', () => {
    const slots: OrganizeSlot[] = Array.from({ length: 8 }, (_, i) => ({
      slotId: `s${i}`,
      contents: i % 2 === 0 ? pocket(`c${i}`) : null,
      sortable: null,
    }));
    // Reverse the four filled pockets.
    const sequence = ['s6', 's4', 's2', 's0'].map((slotId) => ({ slotId }) as SortableEntry);
    const { target, targetSource, movedCount, pagesToAdd } = targetsFromSequence(slots, sequence, 4);
    assertPlanKeepsEveryCard(
      slots.map((s) => s.contents),
      target,
      targetSource,
    );
    const plan = planOf(4, slots.map((s) => s.contents?.cardId ?? null), targetSource, { pagesToAdd });
    expect(plan.movedCount).toBe(movedCount);
    expect(buildPreview(plan).summary).toBe(`${movedCount} cards move`);
  });

  it('keeps a page past the added pages out of the before view even when current is empty', () => {
    const plan = planOf(4, [], [null, null, null, null], { pagesToAdd: 1 });
    const { sections } = buildPreview(plan);
    expect(sections[0].pages[0].before).toEqual([null, null, null, null]);
  });
});

describe('pendingColourNote', () => {
  it('is null for zero or negative counts', () => {
    expect(pendingColourNote(0, true)).toBeNull();
    expect(pendingColourNote(0, false)).toBeNull();
    expect(pendingColourNote(-3, true)).toBeNull();
  });

  it('uses the singular for one card in both queue states', () => {
    expect(pendingColourNote(1, true)).toBe('Working out colours for 1 card…');
    expect(pendingColourNote(1, false)).toBe('1 card not sorted yet');
  });

  it('uses the plural beyond one, including very large counts', () => {
    expect(pendingColourNote(2, false)).toBe('2 cards not sorted yet');
    expect(pendingColourNote(20000, true)).toBe('Working out colours for 20000 cards…');
  });
});
