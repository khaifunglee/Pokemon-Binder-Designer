import { completionPercent } from '../completion';

describe('completionPercent', () => {
  it('rounds down so only a complete binder shows 100', () => {
    expect(completionPercent(1779, 1780)).toBe(99);
    expect(completionPercent(1, 3)).toBe(33);
    expect(completionPercent(2, 3)).toBe(66);
    expect(completionPercent(3, 3)).toBe(100);
  });

  it('guards zero totals', () => {
    expect(completionPercent(0, 0)).toBe(0);
  });
});
