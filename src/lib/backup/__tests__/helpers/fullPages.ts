// Test-only helper (not matched by testMatch, which needs *.test.ts).
const SLOTS_PER_PAGE: Record<string, number> = { '2x2': 4, '3x3': 9, '3x4': 12, '4x3': 12, '4x4': 16 };

export function emptySlot(pageId: string, slotIndex: number, id = `fill-${pageId}-${slotIndex}`) {
  return {
    id,
    page_id: pageId,
    slot_index: slotIndex,
    card_id: null,
    variant: null,
    condition: null,
    dex_number: null,
    seen_card_id: null,
  };
}

type Row = Record<string, unknown>;

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The app always writes every pocket of a page, and restore refuses short pages. Fixtures here
 * list only the pockets a test cares about, so this pads each page with empty pockets in the
 * file's own slot shape. Tests about short pages skip it.
 */
export function withFullPages(backup: unknown): unknown {
  if (!isRow(backup) || !isRow(backup.data)) return backup;
  const { binders: binderRows, pages: pageRows, slots: slotRows } = backup.data;
  if (!Array.isArray(binderRows) || !Array.isArray(pageRows) || !Array.isArray(slotRows)) return backup;
  const shape = slotRows.find(isRow);
  const padded = [...slotRows];
  for (const page of pageRows) {
    if (!isRow(page)) continue;
    const binder = binderRows.find((row) => isRow(row) && row.id === page.binder_id) as Row | undefined;
    const slotsPerPage = SLOTS_PER_PAGE[String(binder?.layout)];
    if (slotsPerPage === undefined) continue;
    for (let slotIndex = 0; slotIndex < slotsPerPage; slotIndex++) {
      const taken = slotRows.some((slot) => isRow(slot) && slot.page_id === page.id && slot.slot_index === slotIndex);
      if (taken) continue;
      // Short ids, so a fixture testing a 200-character page id still pads within limits.
      const filler: Row = { ...(shape ?? {}), ...emptySlot(String(page.id), slotIndex, `fill-${padded.length}`) };
      if (shape !== undefined && !('dex_number' in shape)) delete filler.dex_number;
      if (shape !== undefined && !('seen_card_id' in shape)) delete filler.seen_card_id;
      padded.push(filler);
    }
  }
  return { ...backup, data: { ...backup.data, slots: padded } };
}
