import { escapeCsvField, toCsv } from '../csv';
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

  it.each(['=SUM(A1)', '+1', '-2', '@cmd'])('prefixes %s with an apostrophe', (value) => {
    expect(escapeCsvField(value)).toBe(`'${value}`);
  });

  it('prefixes first and then quotes when both apply', () => {
    expect(escapeCsvField('=A1,B1')).toBe('"\'=A1,B1"');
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
