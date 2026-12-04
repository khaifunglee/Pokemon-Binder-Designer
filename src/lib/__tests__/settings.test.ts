import { parseBoolSetting } from '../settings';

describe('parseBoolSetting', () => {
  it('defaults to true when the setting was never saved', () => {
    expect(parseBoolSetting(null)).toBe(true);
  });

  it('reads the stored strings', () => {
    expect(parseBoolSetting('true')).toBe(true);
    expect(parseBoolSetting('false')).toBe(false);
  });
});
