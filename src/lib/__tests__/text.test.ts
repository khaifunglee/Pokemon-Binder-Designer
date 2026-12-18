import {
  hasDeceptiveCharacters,
  stripDeceptiveCharacters,
  stripInvisible,
  stripSpoofingCharacters,
  truncateText,
} from '../text';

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

// Characters shown text must also lose (but stored text may keep): C1
// controls incl. NEL, the line/paragraph separators and the bidi marks.
const SPOOFING_ONLY = [
  ...Array.from({ length: 0x20 }, (_, i) => String.fromCharCode(0x80 + i)),
  '\u2028',
  '\u2029',
  '\u200e',
  '\u200f',
  '\u061c',
];

describe('stripSpoofingCharacters', () => {
  it.each(SPOOFING_ONLY.map((char) => [char.charCodeAt(0).toString(16), char]))(
    'removes U+%s',
    (_code, char) => {
      expect(stripSpoofingCharacters(`a${char}b`)).toBe('ab');
    },
  );

  it.each(FORBIDDEN.map((char) => [char.charCodeAt(0).toString(16), char]))(
    'removes U+%s like stripDeceptiveCharacters',
    (_code, char) => {
      expect(stripSpoofingCharacters(`a${char}b`)).toBe('ab');
    },
  );

  it('keeps neighbours of the removed ranges and emoji joiners', () => {
    const kept = '\u00a0\u061b\u061d\u200d\u2027\u202f 👨‍👩‍👧 é';
    expect(stripSpoofingCharacters(kept)).toBe(kept);
  });

  it('removes a line separator that would split one line into two', () => {
    expect(stripSpoofingCharacters('line 2: a\u2028line 3: b\u0085c\u200fd')).toBe(
      'line 2: aline 3: bcd',
    );
  });
});

describe('stripInvisible', () => {
  it('stripInvisible removes zero-width characters', () => {
    expect(stripInvisible('Pi\u200Bka\u2060chu\uFEFF')).toBe('Pikachu');
  });

  it('keeps the zero-width joiner that emoji sequences need', () => {
    expect(stripInvisible('👨\u200D👩')).toBe('👨\u200D👩');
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
