/**
 * CSV writer (RFC 4180). Values that a spreadsheet would run as a formula get a leading
 * apostrophe, so a hostile card or binder name can't execute when the file is opened.
 */

const FORMULA_STARTS = ['=', '+', '-', '@'];

export function escapeCsvField(value: string): string {
  const safe = FORMULA_STARTS.some((start) => value.startsWith(start)) ? `'${value}` : value;
  if (/[",\r\n]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
  return safe;
}

/** Header plus rows, CRLF-terminated lines as RFC 4180 specifies. */
export function toCsv(header: readonly string[], rows: readonly (readonly string[])[]): string {
  return [header, ...rows].map((row) => row.map(escapeCsvField).join(',')).join('\r\n') + '\r\n';
}
