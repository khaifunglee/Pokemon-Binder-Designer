import { cleanBinderName, copyName, MAX_BINDER_NAME_LENGTH, repairBinderName } from '../names';

describe('cleanBinderName', () => {
  it('strips control and bidi characters from a typed name', () => {
    expect(cleanBinderName('Main‮ binder\u0007')).toBe('Main binder');
  });

  it('trims surrounding whitespace, as the form already did', () => {
    expect(cleanBinderName('  Main binder \n')).toBe('Main binder');
  });

  it('keeps emoji and accented letters', () => {
    expect(cleanBinderName('Pokémon 👨‍👩‍👧')).toBe('Pokémon 👨‍👩‍👧');
  });

  it('returns an empty string when nothing visible is left', () => {
    expect(cleanBinderName('‮\u0000 ')).toBe('');
  });
});

describe('copyName', () => {
  it('appends " (copy)" to a short name', () => {
    expect(copyName('Main binder')).toBe('Main binder (copy)');
  });

  it('keeps a copy of a 193-character name whole (exactly 200 with the suffix)', () => {
    const name = 'x'.repeat(193);
    expect(copyName(name)).toBe(`${name} (copy)`);
    expect(copyName(name)).toHaveLength(MAX_BINDER_NAME_LENGTH);
  });

  it('truncates the base so the copy is at most 200 characters', () => {
    const copy = copyName('x'.repeat(500));
    expect(copy).toBe(`${'x'.repeat(193)} (copy)`);
    expect(copy).toHaveLength(200);
  });

  it('stays at 200 characters however many times a binder is copied', () => {
    let name = 'Main binder';
    for (let i = 0; i < 100; i++) name = copyName(name);
    expect(name.length).toBeLessThanOrEqual(200);
    expect(name.endsWith(' (copy)')).toBe(true);
  });

  it('never cuts an emoji in half', () => {
    // 192 'x' + one emoji (2 code units) = 194; the cut at 193 lands mid-emoji.
    const copy = copyName('x'.repeat(192) + '🔥🔥');
    expect(copy).toBe(`${'x'.repeat(192)} (copy)`);
  });
});

describe('repairBinderName', () => {
  it('returns null for a name with no deceptive characters', () => {
    expect(repairBinderName('Kanto')).toBeNull();
  });

  it('strips a bidi control', () => {
    expect(repairBinderName('Kan\u202Eto')).toBe('Kanto');
  });

  it('falls back to "Binder" when nothing visible is left', () => {
    expect(repairBinderName('\u202E\u0000')).toBe('Binder');
  });
});
