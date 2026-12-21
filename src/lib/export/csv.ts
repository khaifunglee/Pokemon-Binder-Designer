/**
 * CSV writer (RFC 4180). Free-text columns go through guardFormula first, so a hostile card or
 * binder name can't run as a formula when the file is opened. Numeric columns are left alone.
 */

const FORMULA_STARTS = ['=', '+', '-', '@', '|', '%', '\t', '\r'];

/** Prefixes an apostrophe when the first non-whitespace (or the first) character starts a formula. */
export function guardFormula(value: string): string {
  const firstVisible = value.trimStart()[0];
  const risky = [value[0], firstVisible].some((char) => char !== undefined && FORMULA_STARTS.includes(char));
  return risky ? `'${value}` : value;
}

/** Undoes guardFormula on import, so a re-imported name matches the catalogue again. */
export function stripFormulaGuard(value: string): string {
  return value.startsWith("'") && guardFormula(value.slice(1)) !== value.slice(1) ? value.slice(1) : value;
}

export function escapeCsvField(value: string): string {
  if (/[",\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

/** Header plus rows, CRLF-terminated lines as RFC 4180 specifies. */
export function toCsv(header: readonly string[], rows: readonly (readonly string[])[]): string {
  return [header, ...rows].map((row) => row.map(escapeCsvField).join(',')).join('\r\n') + '\r\n';
}
