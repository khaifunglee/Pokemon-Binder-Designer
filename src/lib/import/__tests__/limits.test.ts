import { MAX_PAGE_INDEX } from '../../backup/validate';
import { UserFacingError } from '../../userFacingError';
import {
  MAX_GROWN_SLOT_ROWS,
  MAX_IMPORT_FILE_BYTES,
  assertImportFileFits,
  growthFitsBackup,
} from '../limits';

describe('growthFitsBackup', () => {
  const base = { existingSlotRows: 0, lastPageIndex: 0, pagesToAdd: 1, slotsPerPage: 9 };

  it('allows growth that adds no pages, even when already over the limit', () => {
    expect(growthFitsBackup({ ...base, existingSlotRows: MAX_GROWN_SLOT_ROWS + 1, pagesToAdd: 0 })).toBe(true);
  });

  it('allows slot rows up to exactly the growth limit', () => {
    expect(growthFitsBackup({ ...base, existingSlotRows: MAX_GROWN_SLOT_ROWS - 9 })).toBe(true);
  });

  it('refuses growth that pushes slot rows past the growth limit', () => {
    expect(growthFitsBackup({ ...base, existingSlotRows: MAX_GROWN_SLOT_ROWS - 8 })).toBe(false);
  });

  it('counts whole pages of slots, not just the cards placed', () => {
    // 4x4 pages: 1,000 pages is 16,000 slot rows.
    const growth = { existingSlotRows: MAX_GROWN_SLOT_ROWS - 15_999, lastPageIndex: 0, pagesToAdd: 1_000, slotsPerPage: 16 };
    expect(growthFitsBackup(growth)).toBe(false);
    expect(growthFitsBackup({ ...growth, existingSlotRows: MAX_GROWN_SLOT_ROWS - 16_000 })).toBe(true);
  });

  it('allows the last new page to land exactly on the max page index', () => {
    expect(growthFitsBackup({ ...base, lastPageIndex: MAX_PAGE_INDEX - 1 })).toBe(true);
  });

  it('refuses growth whose page index would pass the max', () => {
    expect(growthFitsBackup({ ...base, lastPageIndex: MAX_PAGE_INDEX })).toBe(false);
  });

  it('starts a binder with no pages at page index 0', () => {
    // Zero slots per page isolates the page-index rule from the row limit.
    expect(
      growthFitsBackup({ ...base, lastPageIndex: null, pagesToAdd: MAX_PAGE_INDEX + 1, slotsPerPage: 0 }),
    ).toBe(true);
    expect(
      growthFitsBackup({ ...base, lastPageIndex: null, pagesToAdd: MAX_PAGE_INDEX + 2, slotsPerPage: 0 }),
    ).toBe(false);
  });
});

describe('assertImportFileFits', () => {
  it('accepts a file of exactly 5 MB', () => {
    expect(MAX_IMPORT_FILE_BYTES).toBe(5 * 1024 * 1024);
    expect(() => assertImportFileFits(MAX_IMPORT_FILE_BYTES)).not.toThrow();
  });

  it('rejects a bigger file with a message the screen can show', () => {
    expect(() => assertImportFileFits(MAX_IMPORT_FILE_BYTES + 1)).toThrow(UserFacingError);
    expect(() => assertImportFileFits(MAX_IMPORT_FILE_BYTES + 1)).toThrow(
      'This file is too big to import (over 5 MB). Split it and import the parts.',
    );
  });
});
