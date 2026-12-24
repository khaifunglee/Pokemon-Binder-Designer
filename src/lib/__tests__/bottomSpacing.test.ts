import { bottomSpacing, extraBottomSpacing } from '../bottomSpacing';

describe('bottomSpacing', () => {
  it('keeps the design spacing on a phone with a home button', () => {
    expect(bottomSpacing(16, 0)).toBe(16);
    expect(extraBottomSpacing(16, 0)).toBe(0);
  });

  it('clears the home indicator', () => {
    expect(bottomSpacing(16, 34)).toBe(34);
    expect(extraBottomSpacing(16, 34)).toBe(18);
  });
});
