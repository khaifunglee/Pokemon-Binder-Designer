import { pendingColourNote } from '../preview';

describe('pendingColourNote', () => {
  it('is null when nothing is pending', () => {
    expect(pendingColourNote(0, true)).toBeNull();
    expect(pendingColourNote(0, false)).toBeNull();
  });

  it('says colours are being worked out while the queue runs', () => {
    expect(pendingColourNote(5, true)).toBe('Working out colours for 5 cards…');
    expect(pendingColourNote(1, true)).toBe('Working out colours for 1 card…');
  });

  it('says cards are not sorted yet once the queue is idle', () => {
    expect(pendingColourNote(5, false)).toBe('5 cards not sorted yet');
    expect(pendingColourNote(1, false)).toBe('1 card not sorted yet');
  });
});
