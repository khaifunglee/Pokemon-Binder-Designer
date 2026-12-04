import { MAX_COPIES } from './binder/limits';

export interface OwnedAddEntry {
  cardId: string;
  variant: string;
  quantity: number;
}

export interface OwnedAddPlan {
  rows: { cardId: string; variant: string; quantityOwned: number }[];
  /** Card and variant rows whose total went over MAX_COPIES and was capped. */
  cappedCount: number;
}

/**
 * Bulk add (CSV import). Entries for the same card and variant are summed
 * first, so a row is counted as capped once however many entries it had.
 * `existing` is keyed `${cardId}::${variant}`.
 */
export function planOwnedAdds(existing: Map<string, number>, entries: OwnedAddEntry[]): OwnedAddPlan {
  const totals = new Map<string, OwnedAddEntry>();
  for (const e of entries) {
    const key = `${e.cardId}::${e.variant}`;
    const merged = totals.get(key);
    if (merged) merged.quantity += e.quantity;
    else totals.set(key, { ...e });
  }

  let cappedCount = 0;
  const rows: OwnedAddPlan['rows'] = [];
  for (const [key, e] of totals) {
    const total = (existing.get(key) ?? 0) + e.quantity;
    if (total > MAX_COPIES) cappedCount += 1;
    rows.push({ cardId: e.cardId, variant: e.variant, quantityOwned: Math.min(total, MAX_COPIES) });
  }
  return { rows, cappedCount };
}
