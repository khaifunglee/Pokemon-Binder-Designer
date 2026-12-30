import { shuffled } from '../shuffle';

describe('shuffled', () => {
  it('returns every item once and leaves the input alone', () => {
    const input = [1, 2, 3, 4, 5];
    const result = shuffled(input, () => 0);
    expect([...result].sort()).toEqual([1, 2, 3, 4, 5]);
    expect(result).not.toEqual(input);
    expect(input).toEqual([1, 2, 3, 4, 5]);
  });

  it('can give every order', () => {
    // Three items take two random values: one of three places, then one of two.
    const orders = new Set<string>();
    for (const first of [0, 0.4, 0.7]) {
      for (const second of [0, 0.5]) {
        const values = [first, second];
        orders.add(shuffled(['a', 'b', 'c'], () => values.shift() as number).join(''));
      }
    }
    expect([...orders].sort()).toEqual(['abc', 'acb', 'bac', 'bca', 'cab', 'cba']);
  });

  it('handles empty and single lists', () => {
    expect(shuffled([], () => 0.5)).toEqual([]);
    expect(shuffled(['only'], () => 0.5)).toEqual(['only']);
  });
});
