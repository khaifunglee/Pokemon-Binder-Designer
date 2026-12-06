import { MAX_PAGE_INDEX, MAX_ROWS } from '../backup/validate';

export interface BinderGrowth {
  /** Slot rows across every binder; the backup caps the whole table. */
  existingSlotRows: number;
  /** Highest page_index in the binder being grown, or null when it has no pages. */
  lastPageIndex: number | null;
  pagesToAdd: number;
  slotsPerPage: number;
}

/**
 * Whether growing a binder keeps the database restorable: a backup the
 * validator would reject as damaged is worse than refusing the import.
 */
export function growthFitsBackup(growth: BinderGrowth): boolean {
  if (growth.pagesToAdd <= 0) return true;
  const slotRows = growth.existingSlotRows + growth.pagesToAdd * growth.slotsPerPage;
  const lastNewPageIndex = (growth.lastPageIndex ?? -1) + growth.pagesToAdd;
  return slotRows <= MAX_ROWS && lastNewPageIndex <= MAX_PAGE_INDEX;
}
