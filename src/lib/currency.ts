/** Pure currency conversion/formatting for USD-canonical prices. */

/** Currencies we surface in the picker (all present in ECB rates). */
export const SUPPORTED_CURRENCIES = [
  'USD',
  'EUR',
  'GBP',
  'JPY',
  'AUD',
  'CAD',
  'SGD',
  'MYR',
  'CHF',
  'NZD',
  'HKD',
  'KRW',
] as const;

export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

export function isSupportedCurrency(value: unknown): value is SupportedCurrency {
  return typeof value === 'string' && (SUPPORTED_CURRENCIES as readonly string[]).includes(value);
}

export function convertUsd(amountUsd: number, ratePerUsd: number): number {
  return amountUsd * ratePerUsd;
}

/** Yen and won have no minor unit in use. */
const ZERO_DECIMAL_CURRENCIES = new Set<string>(['JPY', 'KRW']);

/**
 * "12.34" → "$12.34" / "€11.20" via Intl when available; falls back to
 * "USD 12.34" if the runtime lacks the currency.
 */
export function formatCurrency(amount: number, currency: string): string {
  const digits = ZERO_DECIMAL_CURRENCIES.has(currency) ? 0 : 2;
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(digits)}`;
  }
}

/**
 * A USD amount in the display currency. Without a cached rate (offline before the first
 * rates fetch) it stays in USD rather than showing a wrong number in the wrong currency.
 */
export function displayCost(usd: number, currency: string, ratePerUsd: number | null): string {
  if (ratePerUsd === null) return formatCurrency(usd, 'USD');
  return formatCurrency(convertUsd(usd, ratePerUsd), currency);
}

/**
 * Validate an exchange-rate API body. Returns null unless `rates` is a non-empty object
 * whose keys are ISO-style codes and whose values are finite numbers > 0, so a
 * malformed response can never reach the rates cache.
 */
export function parseRatesResponse(
  body: unknown,
): { currency: string; ratePerUsd: number }[] | null {
  if (typeof body !== 'object' || body === null) return null;
  const rates = (body as { rates?: unknown }).rates;
  if (typeof rates !== 'object' || rates === null || Array.isArray(rates)) return null;
  const parsed: { currency: string; ratePerUsd: number }[] = [];
  for (const [currency, value] of Object.entries(rates)) {
    if (!/^[A-Z]{3}$/.test(currency)) return null;
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
    parsed.push({ currency, ratePerUsd: value });
  }
  // No rates at all is as useless as a malformed body: refreshing with it would mark the
  // cache fresh while leaving every non-USD currency without a rate.
  if (parsed.length === 0) return null;
  return parsed;
}
