import {
  MAX_SHOWN_CSV_TEXT_LENGTH,
  countText,
  displayCount,
  displayCsvText,
  formatLabel,
  placedPagesText,
  skipBreakdownText,
} from '../display';
import type { SkipKind } from '../types';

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

  it('strips separators that would render one problem row as two', () => {
    expect(displayCsvText('no card "a\u2028line 9: fake" in sv1')).toBe('no card "aline 9: fake" in sv1');
    expect(displayCsvText('no card "a\u0085b" in sv1')).toBe('no card "ab" in sv1');
  });

  it('strips zero-width characters from a row name', () => {
    expect(displayCsvText('no card "Pi\u200Bka\u2060chu\uFEFF" in sv1')).toBe('no card "Pikachu" in sv1');
  });

  it('cuts very long text to a bounded length, marking the cut', () => {
    const shown = displayCsvText(`no card "${'x'.repeat(100_000)}" in sv1`);
    expect(shown.length).toBe(MAX_SHOWN_CSV_TEXT_LENGTH + 1);
    expect(shown.endsWith('…')).toBe(true);
    const fits = 'y'.repeat(MAX_SHOWN_CSV_TEXT_LENGTH);
    expect(displayCsvText(fits)).toBe(fits);
  });
});

describe('formatLabel', () => {
  it('names each format, flagging Collectr as unverified', () => {
    expect(formatLabel('pkmnbindr')).toBe('pkmnbindr');
    expect(formatLabel('tcgplayer')).toBe('TCGplayer');
    expect(formatLabel('collectr')).toBe('Collectr (unverified)');
    expect(formatLabel('generic')).toBe('Other CSV');
  });
});

describe('skipBreakdownText', () => {
  const skip = (kind: SkipKind) => ({ line: 2, kind, reason: 'x' });

  it('is null when nothing was skipped', () => {
    expect(skipBreakdownText([])).toBeNull();
  });

  it('counts skips by reason', () => {
    expect(skipBreakdownText([skip('japanese'), skip('japanese'), skip('sealed')])).toBe(
      '3 skipped: 2 Japanese, 1 sealed',
    );
  });

  it('reads bad-quantity and no-identity as unreadable, not-pokemon as not Pokémon', () => {
    expect(skipBreakdownText([skip('bad-quantity'), skip('no-identity')])).toBe(
      '2 skipped: 2 unreadable',
    );
    expect(skipBreakdownText([skip('not-pokemon')])).toBe('1 skipped: 1 not Pokémon');
  });

  it('orders Japanese, sealed, not Pokémon, unreadable', () => {
    expect(
      skipBreakdownText([skip('no-identity'), skip('not-pokemon'), skip('sealed'), skip('japanese')]),
    ).toBe('4 skipped: 1 Japanese, 1 sealed, 1 not Pokémon, 1 unreadable');
  });

  it('caps huge counts with displayCount', () => {
    const many = Array.from({ length: 1000 }, () => skip('sealed'));
    expect(skipBreakdownText(many)).toBe('999+ skipped: 999+ sealed');
  });
});

describe('placedPagesText', () => {
  it('names one page or a range', () => {
    expect(placedPagesText(2, 2)).toBe('Placed on page 2.');
    expect(placedPagesText(2, 4)).toBe('Placed on pages 2–4.');
  });

  it('is null when nothing was placed', () => {
    expect(placedPagesText(null, null)).toBeNull();
  });
});

describe('countText', () => {
  it('uses the singular for exactly one', () => {
    expect(countText(1, 'page', 'pages')).toBe('1 page');
    expect(countText(1, 'row', 'rows')).toBe('1 row');
  });

  it('uses the plural otherwise, including zero', () => {
    expect(countText(0, 'row', 'rows')).toBe('0 rows');
    expect(countText(2, 'page', 'pages')).toBe('2 pages');
    expect(countText(20_000, 'row', 'rows')).toBe('20000 rows');
  });

  it('can show a capped count from a file', () => {
    expect(countText(1e308, 'card', 'cards', displayCount(1e308))).toBe('999+ cards');
    expect(countText(1, 'card', 'cards', displayCount(1))).toBe('1 card');
  });
});

describe('skipBreakdownText zero copies', () => {
  const skip = (kind: SkipKind) => ({ line: 2, kind, reason: 'x' });

  it('reads zero-quantity as "with 0 copies", between not Pokémon and unreadable', () => {
    expect(skipBreakdownText([skip('not-pokemon'), skip('zero-quantity')])).toBe(
      '2 skipped: 1 not Pokémon, 1 with 0 copies',
    );
    expect(
      skipBreakdownText([skip('bad-quantity'), skip('zero-quantity'), skip('not-pokemon')]),
    ).toBe('3 skipped: 1 not Pokémon, 1 with 0 copies, 1 unreadable');
  });
});
