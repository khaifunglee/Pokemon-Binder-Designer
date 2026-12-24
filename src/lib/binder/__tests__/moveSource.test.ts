import { findMoveSource } from '../moveSource';

const pocket = (id: string, cardId: string | null, variant: string | null) => ({
  slot: { id, cardId, variant },
});
const remembered = { slotId: 's1', cardId: 'sv1-1', variant: 'normal' };

describe('findMoveSource', () => {
  it('returns the current pocket when it still holds the same card and variant', () => {
    const current = pocket('s1', 'sv1-1', 'normal');
    expect(findMoveSource([{ pockets: [pocket('s0', null, null)] }, { pockets: [current] }], remembered)).toBe(
      current,
    );
  });

  it.each([
    ['the pocket is gone', [pocket('s2', 'sv1-1', 'normal')]],
    ['another card is in it', [pocket('s1', 'sv1-2', 'normal')]],
    ['the variant changed', [pocket('s1', 'sv1-1', 'holofoil')]],
    ['it was emptied', [pocket('s1', null, null)]],
  ])('returns null when %s', (_, pockets) => {
    expect(findMoveSource([{ pockets }], remembered)).toBeNull();
  });
});
