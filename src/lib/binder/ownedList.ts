import type { StatsSortItem } from '../template/statsSort';
import { compareCollectorNumbers } from './sort';

export interface OwnedRow {
  slotId: string;
  cardId: string;
  variant: string;
  name: string;
  number: string;
  setId: string;
  setName: string;
  releaseDate: string;
  /** Lowest national Pokédex number on the card; null when it has none. */
  dexNumber: number | null;
  /** Stored TCGplayer market price (USD) of the placed variant; null when none is stored. */
  priceUsd: number | null;
  priceFetchedAt: Date | null;
}

export interface OwnedValue {
  totalUsd: number;
  pricedCount: number;
  unpricedCount: number;
  /** Oldest fetchedAt among the priced rows; null when none is priced. */
  oldestPriceAt: Date | null;
}

/** Sums the stored prices of the pockets (one row = one pocket, so duplicates count each time). */
export function ownedValue(rows: readonly OwnedRow[]): OwnedValue {
  let totalUsd = 0;
  let pricedCount = 0;
  let oldestPriceAt: Date | null = null;
  for (const row of rows) {
    if (row.priceUsd === null) continue;
    totalUsd += row.priceUsd;
    pricedCount += 1;
    if (row.priceFetchedAt !== null && (oldestPriceAt === null || row.priceFetchedAt < oldestPriceAt)) {
      oldestPriceAt = row.priceFetchedAt;
    }
  }
  return { totalUsd, pricedCount, unpricedCount: rows.length - pricedCount, oldestPriceAt };
}

/** What the shared stats sort reads from an owned row. */
export function ownedSortItem(row: OwnedRow): StatsSortItem {
  return {
    priceUsd: row.priceUsd,
    setReleaseDate: row.releaseDate,
    setId: row.setId,
    number: row.number,
    dexNumber: row.dexNumber,
    name: row.name,
  };
}

/** Undated sets ('' when TCGdex omits the date) sort after every dated set, in either direction. */
function compareReleaseDates(a: string, b: string, direction: 'asc' | 'desc'): number {
  if (a === b) return 0;
  if (a === '') return 1;
  if (b === '') return -1;
  const ascending = a < b ? -1 : 1;
  return direction === 'asc' ? ascending : -ascending;
}

function compareWithinSet(a: OwnedRow, b: OwnedRow): number {
  return compareCollectorNumbers(a.number, b.number) || a.variant.localeCompare(b.variant);
}

/** Owned cards grouped per set, oldest set first, for the collection binder stats section list. */
export function ownedBySet(rows: readonly OwnedRow[]): { setId: string; setName: string; data: OwnedRow[] }[] {
  const bySet = new Map<string, { setId: string; setName: string; releaseDate: string; data: OwnedRow[] }>();
  for (const row of rows) {
    const section = bySet.get(row.setId);
    if (section) section.data.push(row);
    else bySet.set(row.setId, { setId: row.setId, setName: row.setName, releaseDate: row.releaseDate, data: [row] });
  }
  return [...bySet.values()]
    .sort((a, b) => compareReleaseDates(a.releaseDate, b.releaseDate, 'asc') || a.setId.localeCompare(b.setId))
    .map(({ setId, setName, data }) => ({ setId, setName, data: data.sort(compareWithinSet) }));
}
