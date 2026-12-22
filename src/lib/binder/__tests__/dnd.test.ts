import {
  chipDropIndex,
  edgeDirection,
  floatingCardOrigin,
  isHoldRelease,
  moveItem,
  pocketAt,
  pocketOrigin,
} from '../dnd';
import type { GridGeometry } from '../dnd';

const geom: GridGeometry = {
  originX: 20,
  originY: 100,
  pocketWidth: 100,
  pocketHeight: 140,
  gap: 6,
  rows: 3,
  cols: 3,
};

describe('pocketAt', () => {
  it('hits pocket centers', () => {
    expect(pocketAt(geom, 70, 170)).toBe(0); // center of (0,0)
    expect(pocketAt(geom, 70 + 106, 170)).toBe(1);
    expect(pocketAt(geom, 70, 170 + 146)).toBe(3);
    expect(pocketAt(geom, 70 + 2 * 106, 170 + 2 * 146)).toBe(8);
  });

  it('snaps gap points to the nearest cell', () => {
    // x=122 is in the gap between col 0 (ends 120) and col 1 (starts 126)
    expect(pocketAt(geom, 122, 170)).toBe(0);
    expect(pocketAt(geom, 125, 170)).toBe(1);
  });

  it('returns null outside the grid', () => {
    expect(pocketAt(geom, 5, 170)).toBeNull(); // left of grid
    expect(pocketAt(geom, 70, 50)).toBeNull(); // above
    expect(pocketAt(geom, 20 + 3 * 106 + 10, 170)).toBeNull(); // right
    expect(pocketAt(geom, 70, 100 + 3 * 146 + 10)).toBeNull(); // below
  });

  it('covers every cell round-trip', () => {
    for (let row = 0; row < geom.rows; row++) {
      for (let col = 0; col < geom.cols; col++) {
        const x = geom.originX + col * 106 + 50;
        const y = geom.originY + row * 146 + 70;
        expect(pocketAt(geom, x, y)).toBe(row * geom.cols + col);
      }
    }
  });
});

describe('edgeDirection', () => {
  it('detects both edges with a dead center', () => {
    expect(edgeDirection(10, 400, 40)).toBe(-1);
    expect(edgeDirection(40, 400, 40)).toBe(-1);
    expect(edgeDirection(200, 400, 40)).toBe(0);
    expect(edgeDirection(360, 400, 40)).toBe(1);
    expect(edgeDirection(395, 400, 40)).toBe(1);
  });
});

describe('pocketOrigin', () => {
  it('gives the top-left of each pocket, the inverse of pocketAt', () => {
    expect(pocketOrigin(geom, 0)).toEqual({ x: 20, y: 100 });
    expect(pocketOrigin(geom, 4)).toEqual({ x: 20 + 106, y: 100 + 146 });
    for (let index = 0; index < geom.rows * geom.cols; index++) {
      const { x, y } = pocketOrigin(geom, index);
      expect(pocketAt(geom, x + 1, y + 1)).toBe(index);
    }
  });
});

describe('chipDropIndex', () => {
  // Three 50-wide chips with 10 between them: centers at 25, 85, 145.
  const lefts = [0, 60, 120];
  const widths = [50, 50, 50];

  it('keeps the chip in place for a small nudge', () => {
    expect(chipDropIndex(lefts, widths, 1, 20)).toBe(1);
    expect(chipDropIndex(lefts, widths, 1, -20)).toBe(1);
  });

  it('moves the chip past every chip whose center it crosses', () => {
    expect(chipDropIndex(lefts, widths, 0, 70)).toBe(1); // center 95 passes 85
    expect(chipDropIndex(lefts, widths, 0, 130)).toBe(2); // center 155 passes 145
    expect(chipDropIndex(lefts, widths, 2, -70)).toBe(1); // center 75 is left of 85
    expect(chipDropIndex(lefts, widths, 2, -130)).toBe(0);
  });

  it('stays within the strip when dragged past either end', () => {
    expect(chipDropIndex(lefts, widths, 1, 1000)).toBe(2);
    expect(chipDropIndex(lefts, widths, 1, -1000)).toBe(0);
  });

  it('returns -1 when no chip is being dragged or it has not been measured', () => {
    expect(chipDropIndex(lefts, widths, -1, 0)).toBe(-1);
    expect(chipDropIndex([0], [50], 2, 0)).toBe(-1);
  });
});

describe('moveItem', () => {
  it('moves an item forwards or backwards without touching the input', () => {
    const keys = ['red', 'blue', 'green', 'gold'];
    expect(moveItem(keys, 0, 2)).toEqual(['blue', 'green', 'red', 'gold']);
    expect(moveItem(keys, 3, 1)).toEqual(['red', 'gold', 'blue', 'green']);
    expect(moveItem(keys, 1, 1)).toEqual(keys);
    expect(keys).toEqual(['red', 'blue', 'green', 'gold']);
  });

  it('returns a copy unchanged for an index out of range', () => {
    expect(moveItem(['a', 'b'], 5, 0)).toEqual(['a', 'b']);
    expect(moveItem(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
  });
});

describe('isHoldRelease', () => {
  it('is true when the card is released over the pocket it was picked up from', () => {
    expect(isHoldRelease('slot-1', 'slot-1')).toBe(true);
  });

  it('is false when released over another pocket or outside the grid', () => {
    expect(isHoldRelease('slot-1', 'slot-2')).toBe(false);
    expect(isHoldRelease('slot-1', null)).toBe(false);
  });
});

describe('floatingCardOrigin', () => {
  const card = { width: 120, height: 168 };

  it('centres the card on the finger when its container starts below a header', () => {
    // The finger is in window coordinates, the card is drawn inside the container.
    const origin = floatingCardOrigin({ x: 200, y: 400 }, { x: 0, y: 103 }, card);
    const centreInWindow = { x: origin.x + 60, y: origin.y + 84 + 103 };
    expect(centreInWindow).toEqual({ x: 200, y: 400 });
  });

  it('allows for a container that is inset from the left', () => {
    expect(floatingCardOrigin({ x: 200, y: 400 }, { x: 20, y: 0 }, card)).toEqual({ x: 120, y: 316 });
  });
});
