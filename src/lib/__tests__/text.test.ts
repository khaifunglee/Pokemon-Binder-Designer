import { hasDeceptiveCharacters, stripDeceptiveCharacters, truncateText } from '../text';

// Every character the rule forbids: C0 controls, DEL and the bidi embedding,
// override and isolate controls.
const FORBIDDEN = [
  ...Array.from({ length: 0x20 }, (_, code) => String.fromCharCode(code)),
  '\u007f',
  '‪',
  '‫',
  '‬',
  '‭',
  '‮',
  '⁦',
  '⁧',
  '⁨',
  '⁩',
];

// Neighbours of the forbidden ranges, and characters emoji and scripts need.
const ALLOWED = [
  ' ',
  '~',
  '\u0080',
  '​',
  '‍',
  '‎',
  ' ',
  ' ',
  '⁥',
  '⁪',
  '﻿',
  '👨‍👩‍👧',
  'é',
  'ポケモン',
];

describe('hasDeceptiveCharacters', () => {
  it.each(FORBIDDEN.map((char) => [char.charCodeAt(0).toString(16), char]))(
    'flags U+%s',
    (_code, char) => {
      expect(hasDeceptiveCharacters(`a${char}b`)).toBe(true);
    },
  );

  it.each(ALLOWED)('allows %j', (text) => {
    expect(hasDeceptiveCharacters(text)).toBe(false);
  });
});

describe('stripDeceptiveCharacters', () => {
  it('removes every forbidden character and keeps the rest', () => {
    expect(stripDeceptiveCharacters(`My\u0000 bin‮der\r\n⁦x\u007f`)).toBe('My binderx');
  });

  it('keeps emoji ZWJ sequences intact', () => {
    expect(stripDeceptiveCharacters('Family 👨‍👩‍👧')).toBe('Family 👨‍👩‍👧');
  });
});

describe('truncateText', () => {
  it('returns short text unchanged', () => {
    expect(truncateText('abc', 3)).toBe('abc');
  });

  it('cuts to the limit', () => {
    expect(truncateText('abcdef', 4)).toBe('abcd');
  });

  it('never leaves half a surrogate pair', () => {
    expect(truncateText('ab🔥', 3)).toBe('ab');
  });
});
