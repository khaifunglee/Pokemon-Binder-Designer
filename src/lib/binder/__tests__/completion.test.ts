import { completionPercent } from '../completion';

describe('completionPercent', () => {
  it('rounds and guards zero totals', () => {
    expect(completionPercent(1, 3)).toBe(33);
    expect(completionPercent(3, 3)).toBe(100);
    expect(completionPercent(0, 0)).toBe(0);
  });
});
