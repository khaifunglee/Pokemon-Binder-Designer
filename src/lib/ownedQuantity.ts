import { MAX_COPIES } from './binder/limits';

export interface OwnedAdjust {
  /** null removes the collection row. */
  next: number | null;
  /** + was tapped at the cap: nothing changes and the user is told why. */
  atLimit: boolean;
}

/** One checklist +/- tap. The count never goes above MAX_COPIES. */
export function planOwnedAdjust(current: number, delta: number): OwnedAdjust {
  const atLimit = delta > 0 && current >= MAX_COPIES;
  const next = Math.min(current + delta, MAX_COPIES);
  return { next: next <= 0 ? null : next, atLimit };
}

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
