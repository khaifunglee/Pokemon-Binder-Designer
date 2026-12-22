import type { OrganizePlan, PocketContents } from '../organize';
import { pageMoves } from '../pageMoves';

type MovesPlan = Pick<OrganizePlan, 'current' | 'target' | 'targetSource' | 'slotsPerPage'>;

const card = (cardId: string): PocketContents => ({ cardId, variant: 'normal', condition: null });

/** A plan from card ids (null = empty pocket); target contents follow targetSource. */
function plan(
  slotsPerPage: number,
  current: (string | null)[],
  targetSource: (number | null)[],
): MovesPlan {
  const currentPockets = current.map((id) => (id === null ? null : card(id)));
  return {
    slotsPerPage,
    current: currentPockets,
    targetSource,
    target: targetSource.map((source) => (source === null ? null : currentPockets[source])),
  };
}

describe('pageMoves', () => {
  it('slides cards that swap pockets on the same page', () => {
    const swap = plan(4, ['A', 'B', null, null], [1, 0, null, null]);
    expect(pageMoves(swap, 0)).toEqual([
      { from: 1, to: 0, cardId: 'B', variant: 'normal' },
      { from: 0, to: 1, cardId: 'A', variant: 'normal' },
    ]);
  });

  it('fades in a card that arrives from another page', () => {
    // B moves from page 2 (ordinal 2) to page 1 (ordinal 1).
    const arrival = plan(2, ['A', null, 'B', null], [0, 2, null, null]);
    expect(pageMoves(arrival, 0)).toEqual([{ from: null, to: 1, cardId: 'B', variant: 'normal' }]);
  });

  it('slides out a card that leaves for another page', () => {
    const departure = plan(2, ['A', null, 'B', null], [0, 2, null, null]);
    expect(pageMoves(departure, 1)).toEqual([{ from: 0, to: null, cardId: 'B', variant: 'normal' }]);
  });

  it('returns nothing for a page whose cards all stay put', () => {
    const unchanged = plan(2, ['A', 'B', 'C', null], [0, 1, null, 2]);
    // Page 2's C moves to its slot 1, so only page 1 is untouched.
    expect(pageMoves(unchanged, 0)).toEqual([]);
    expect(pageMoves(plan(2, ['A', 'B'], [0, 1]), 0)).toEqual([]);
  });

  it('gives a page the re-sort adds only arrivals', () => {
    // One page today; B goes to the added page 2.
    const grown = plan(2, ['A', 'B'], [0, null, 1, null]);
    expect(pageMoves(grown, 1)).toEqual([{ from: null, to: 0, cardId: 'B', variant: 'normal' }]);
    expect(pageMoves(grown, 0)).toEqual([{ from: 1, to: null, cardId: 'B', variant: 'normal' }]);
  });

  it('lists slides and arrivals by target pocket, then departures', () => {
    // Page 0: A slides 0 → 1, C arrives at 0, B leaves for page 1.
    const mixed = plan(2, ['A', 'B', 'C', null], [2, 0, 1, null]);
    expect(pageMoves(mixed, 0)).toEqual([
      { from: null, to: 0, cardId: 'C', variant: 'normal' },
      { from: 0, to: 1, cardId: 'A', variant: 'normal' },
      { from: 1, to: null, cardId: 'B', variant: 'normal' },
    ]);
  });

  it('never returns more than two moves per pocket on the page', () => {
    // Every card on page 0 leaves and every pocket gets a card from page 1.
    const fullTurnover = plan(2, ['A', 'B', 'C', 'D'], [2, 3, 0, 1]);
    expect(pageMoves(fullTurnover, 0)).toHaveLength(4);

    // A full 4x4 binder of three pages, reversed: no page exceeds 2 × 16 moves.
    const slotsPerPage = 16;
    const ids = Array.from({ length: slotsPerPage * 3 }, (_, i) => `c${i}`);
    const reversed = plan(slotsPerPage, ids, ids.map((_, i) => ids.length - 1 - i));
    for (let page = 0; page < 3; page++) {
      expect(pageMoves(reversed, page).length).toBeLessThanOrEqual(2 * slotsPerPage);
    }
  });

  it('carries each card’s variant for slides, arrivals and departures', () => {
    const pocket = (cardId: string, variant: string | null): PocketContents => ({
      cardId,
      variant,
      condition: null,
    });
    // Page 0: A slides 0 → 1, C arrives at 0, B leaves for page 1.
    const current = [pocket('A', 'holo'), pocket('B', 'reverse'), pocket('C', null), null];
    const mixed: MovesPlan = {
      slotsPerPage: 2,
      current,
      targetSource: [2, 0, 1, null],
      target: [current[2], current[0], current[1], null],
    };
    expect(pageMoves(mixed, 0)).toEqual([
      { from: null, to: 0, cardId: 'C', variant: null },
      { from: 0, to: 1, cardId: 'A', variant: 'holo' },
      { from: 1, to: null, cardId: 'B', variant: 'reverse' },
    ]);
  });
});
