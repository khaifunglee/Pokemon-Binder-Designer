import { UserFacingError } from '../userFacingError';

/**
 * Minimal RFC 4180 CSV parser — quoted fields, escaped quotes ("" inside
 * quotes), commas and newlines inside quotes, CRLF/LF endings. No deps;
 * import files are small enough to parse in one pass off the UI thread.
 * With `maxRows`, parsing stops once one more row than that has been read, so
 * the caller can refuse an oversized file before all of it is built.
 */
export function parseCsv(text: string, maxRows: number = Infinity): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;

  const endField = () => {
    row.push(field);
    field = '';
  };
  const endRow = () => {
    endField();
    // Rows that are entirely empty (blank lines) are dropped, and don't count.
    if (row.some((f) => f.trim() !== '')) rows.push(row);
    row = [];
  };

  while (i < text.length && rows.length <= maxRows) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += ch;
      i++;
      continue;
    }
    if (ch === '"' && field === '') {
      inQuotes = true;
      i++;
      continue;
    }
    if (ch === ',') {
      endField();
      i++;
      continue;
    }
    if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      endRow();
      i++;
      continue;
    }
    if (ch === '\n') {
      endRow();
      i++;
      continue;
    }
    field += ch;
    i++;
  }
  // Otherwise everything after the stray quote would be read as one field and lost.
  if (inQuotes) {
    throw new UserFacingError('This file has a quote that is never closed. Fix it and try again.');
  }
  // Trailing field/row without final newline.
  if (field !== '' || row.length > 0) endRow();

  return rows;
}
