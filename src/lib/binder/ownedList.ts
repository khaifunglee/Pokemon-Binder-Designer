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

/** Flat owned list, newest set first. */
export function ownedNewestFirst(rows: readonly OwnedRow[]): OwnedRow[] {
  return [...rows].sort(
    (a, b) =>
      compareReleaseDates(a.releaseDate, b.releaseDate, 'desc') ||
      a.setId.localeCompare(b.setId) ||
      compareWithinSet(a, b),
  );
}
