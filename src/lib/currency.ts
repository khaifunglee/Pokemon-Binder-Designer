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

/**
 * "12.34" → "$12.34" / "€11.20" via Intl when available; falls back to
 * "USD 12.34" if the runtime lacks the currency.
 */
export function formatCurrency(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}
