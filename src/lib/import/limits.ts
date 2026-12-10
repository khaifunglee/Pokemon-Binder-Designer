import { MAX_PAGE_INDEX, MAX_ROWS } from '../backup/validate';
import { UserFacingError } from '../userFacingError';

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

/** Biggest CSV the import reads; real collection exports are far smaller. */
export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;

/** Refuses a file before it is read into memory, with a message the screen can show. */
export function assertImportFileFits(bytes: number): void {
  if (bytes > MAX_IMPORT_FILE_BYTES) {
    throw new UserFacingError(
      'This file is too big to import (over 5 MB). Split it and import the parts.',
    );
  }
}

/** Most data rows one import reads; a bigger file has to be split. */
export const MAX_IMPORT_ROWS = 20_000;

/** Longest mapped cell a row may hold; real names, sets and numbers are far shorter. */
export const MAX_IMPORT_CELL_LENGTH = 500;
