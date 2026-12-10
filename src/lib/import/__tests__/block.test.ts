import { findImportBlock } from '../block';

// x = filled pocket, . = empty pocket
const p = (s: string) => [...s].map((c) => ({ cardId: c === 'x' ? 'c' : null }));

describe('findImportBlock', () => {
  it('skips a gap that is too small and takes the next one that fits', () => {
    expect(findImportBlock(p('x..x...x'), 3)).toEqual({ startIndex: 4, pocketsToAppend: 0 });
  });

  it('takes the first gap that fits', () => {
    expect(findImportBlock(p('x..x..'), 2)).toEqual({ startIndex: 1, pocketsToAppend: 0 });
  });

  it('uses a short tail and tops it up with new pockets', () => {
    expect(findImportBlock(p('xx.x..'), 3)).toEqual({ startIndex: 4, pocketsToAppend: 1 });
  });

  it('adds nothing when the block exactly fills the tail', () => {
    expect(findImportBlock(p('x...'), 3)).toEqual({ startIndex: 1, pocketsToAppend: 0 });
  });

  it('appends everything for an empty binder', () => {
    expect(findImportBlock(p(''), 4)).toEqual({ startIndex: 0, pocketsToAppend: 4 });
  });

  it('starts at 0 for an all-empty binder', () => {
    expect(findImportBlock(p('....'), 2)).toEqual({ startIndex: 0, pocketsToAppend: 0 });
  });

  const userCase = 'x' + '.'.repeat(8) + '.'.repeat(72) + 'x' + '.'.repeat(8);

  it('lets a run cross page boundaries', () => {
    expect(findImportBlock(p(userCase), 20)).toEqual({ startIndex: 1, pocketsToAppend: 0 });
  });

  it('starts right after the last card when no gap is big enough', () => {
    expect(findImportBlock(p(userCase), 100)).toEqual({ startIndex: 82, pocketsToAppend: 92 });
  });

  it('returns null for a block size of 0', () => {
    expect(findImportBlock(p('x.'), 0)).toBeNull();
  });
});
