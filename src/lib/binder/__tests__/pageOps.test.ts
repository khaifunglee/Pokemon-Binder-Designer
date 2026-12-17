import { deletePageMessage, movedPageOrder } from '../pageOps';

describe('movedPageOrder', () => {
  it('moves a page forward', () => {
    expect(movedPageOrder(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
  });
  it('moves a page backward', () => {
    expect(movedPageOrder(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
  });
  it('does not change the input', () => {
    const input = ['a', 'b', 'c'];
    movedPageOrder(input, 0, 1);
    expect(input).toEqual(['a', 'b', 'c']);
  });
  it('throws when from or to is out of range', () => {
    expect(() => movedPageOrder(['a', 'b'], -1, 0)).toThrow();
    expect(() => movedPageOrder(['a', 'b'], 0, 2)).toThrow();
    expect(() => movedPageOrder(['a', 'b'], 2, 0)).toThrow();
    expect(() => movedPageOrder(['a', 'b'], 0, 0.5)).toThrow();
  });
});

describe('deletePageMessage', () => {
  it('uses the plural form for several cards', () => {
    expect(deletePageMessage(3, 5)).toBe(
      "Page 3 holds 5 cards. They'll be removed from this binder but stay in your collection.",
    );
  });
  it('uses the singular form for one card', () => {
    expect(deletePageMessage(2, 1)).toBe(
      "Page 2 holds 1 card. It'll be removed from this binder but stay in your collection.",
    );
  });
});
