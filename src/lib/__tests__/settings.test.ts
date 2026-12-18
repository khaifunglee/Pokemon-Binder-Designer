import { parseBoolSetting, parseHomeFilter, parseHomeSort } from '../settings';

describe('parseBoolSetting', () => {
  it('defaults to true when the setting was never saved', () => {
    expect(parseBoolSetting(null)).toBe(true);
  });

  it('reads the stored strings', () => {
    expect(parseBoolSetting('true')).toBe(true);
    expect(parseBoolSetting('false')).toBe(false);
  });
});

describe('home list preferences', () => {
  it('reads saved values', () => {
    expect(parseHomeFilter('template')).toBe('template');
    expect(parseHomeFilter('collection')).toBe('collection');
    expect(parseHomeSort('created')).toBe('created');
    expect(parseHomeSort('name')).toBe('name');
  });

  it('falls back to the defaults for missing or garbage values', () => {
    expect(parseHomeFilter(null)).toBe('all');
    expect(parseHomeFilter('everything')).toBe('all');
    expect(parseHomeFilter('constructor')).toBe('all');
    expect(parseHomeSort(null)).toBe('modified');
    expect(parseHomeSort('')).toBe('modified');
    expect(parseHomeSort('__proto__')).toBe('modified');
  });
});
