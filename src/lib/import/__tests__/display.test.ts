import { displayCount, displayCsvText } from '../display';

describe('displayCount', () => {
  it('shows counts up to 999 as they are', () => {
    expect(displayCount(1)).toBe('1');
    expect(displayCount(999)).toBe('999');
  });

  it('caps larger counts at 999+', () => {
    expect(displayCount(1000)).toBe('999+');
    expect(displayCount(1e308)).toBe('999+');
    expect(displayCount(Infinity)).toBe('999+');
  });
});

describe('displayCsvText', () => {
  it('strips line breaks and bidi overrides from CSV text', () => {
    expect(displayCsvText('no card "abc‮gpj.exe" in sv1')).toBe('no card "abcgpj.exe" in sv1');
    expect(displayCsvText('set not recognized: "a\r\nb"')).toBe('set not recognized: "ab"');
  });

  it('keeps ordinary text and emoji joiners', () => {
    expect(displayCsvText('Pikachu ex 👨‍👩')).toBe('Pikachu ex 👨‍👩');
  });
});
