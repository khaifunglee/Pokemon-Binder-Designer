import { escapeCsvField, guardFormula, toCsv } from '../csv';
import { parseCsv } from '../../import/csv';

describe('escapeCsvField', () => {
  it('leaves plain text alone, including non-ASCII and empty', () => {
    expect(escapeCsvField('Flabébé')).toBe('Flabébé');
    expect(escapeCsvField('')).toBe('');
  });

  it('quotes commas, quotes and line breaks, doubling inner quotes', () => {
    expect(escapeCsvField('Mr. Mime, "the" mime')).toBe('"Mr. Mime, ""the"" mime"');
    expect(escapeCsvField('a\r\nb')).toBe('"a\r\nb"');
    expect(escapeCsvField('a\nb')).toBe('"a\nb"');
  });

  it('does not alter formula-looking values; guarding is the caller\'s choice', () => {
    expect(escapeCsvField('-2')).toBe('-2');
  });
});

describe('guardFormula', () => {
  it.each(['=SUM(A1)', '+1', '-2', '@cmd', '|cmd', '%cmd', '\tcmd', '\rcmd'])('prefixes %j with an apostrophe', (value) => {
    expect(guardFormula(value)).toBe(`'${value}`);
  });

  it.each([' =SUM(A1)', '  @cmd', '\n+1', ' |cmd', ' %cmd'])('checks the first non-whitespace character of %j', (value) => {
    expect(guardFormula(value)).toBe(`'${value}`);
  });

  it('leaves ordinary text alone', () => {
    expect(guardFormula('Pikachu')).toBe('Pikachu');
    expect(guardFormula('')).toBe('');
    expect(guardFormula('   ')).toBe('   ');
  });

  it('prefixes first and then quoting applies', () => {
    expect(escapeCsvField(guardFormula('=A1,B1'))).toBe('"\'=A1,B1"');
  });
});

describe('toCsv', () => {
  it('writes CRLF-terminated rows that the app parser reads back', () => {
    const rows = [['a,b', 'say "hi"', 'line\nbreak', 'é']];
    const text = toCsv(['x', 'y', 'z', 'w'], rows);
    expect(text.endsWith('\r\n')).toBe(true);
    expect(parseCsv(text)).toEqual([['x', 'y', 'z', 'w'], ...rows]);
  });
});
