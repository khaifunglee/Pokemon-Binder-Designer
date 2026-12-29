import { repairBinderName } from '../binder/names';
import { planStackOn } from '../binder/stacking';
import type { StackSlot } from '../binder/stacking';
import type { BackupData, RawRow } from './format';

/**
 * v6 -> v7 backup data: copy counts become "owned" (always 1) plus a
 * has_spares flag. Pure; the input is never mutated.
 */
export function upgradeToSpares(data: BackupData): BackupData {
  const collection: RawRow[] = data.collection.map((row) => ({
    ...row,
    has_spares: Number(row.quantity_owned) > 1 ? 1 : 0,
  }));
  const rowFor = new Map<string, RawRow>();
  const keyOf = (cardId: string, variant: string) => `${cardId}\u0000${variant}`;
  for (const row of collection) rowFor.set(keyOf(String(row.card_id), String(row.variant)), row);

  // Extra copies placed in a pocket count as spares of that variant. Written as
  // !(> 1) so a missing count (NaN) is skipped, as NULL is in migration 0006.
  // Non-numeric text is also skipped here, though SQLite would compare TEXT
  // as greater than 1; only a hand-edited file can hold it, and inventing
  // spares from it would be worse.
  for (const slot of data.slots) {
    if (slot.card_id === null || slot.variant === null || !(Number(slot.quantity) > 1)) continue;
    const key = keyOf(String(slot.card_id), String(slot.variant));
    const existing = rowFor.get(key);
    if (existing) {
      existing.has_spares = 1;
    } else {
      const created: RawRow = {
        card_id: slot.card_id,
        variant: slot.variant,
        quantity_owned: 1,
        has_spares: 1,
      };
      collection.push(created);
      rowFor.set(key, created);
    }
  }

  const slots: RawRow[] = data.slots.map((slot) => ({ ...slot }));
  const pageIndexById = new Map(data.pages.map((page) => [String(page.id), Number(page.page_index)]));
  const binderIdByPage = new Map(data.pages.map((page) => [String(page.id), String(page.binder_id)]));
  // One pass instead of a filter per binder, so a large backup stays linear.
  const slotsByBinder = new Map<string, RawRow[]>();
  for (const slot of slots) {
    const binderId = binderIdByPage.get(String(slot.page_id));
    if (binderId === undefined) continue;
    const group = slotsByBinder.get(binderId);
    if (group) group.push(slot);
    else slotsByBinder.set(binderId, [slot]);
  }

  // Upgrades run before validation, so a crafted file may repeat a binder thousands of
  // times; re-stacking the same pockets for each would hang the restore.
  const stackedIds = new Set(
    data.binders.filter((binder) => Number(binder.variant_stacking) === 1).map((binder) => String(binder.id)),
  );
  for (const binderId of stackedIds) {
    const binderSlots = (slotsByBinder.get(binderId) ?? [])
      .slice()
      .sort(
        (a, b) =>
          (pageIndexById.get(String(a.page_id)) ?? 0) - (pageIndexById.get(String(b.page_id)) ?? 0) ||
          Number(a.slot_index) - Number(b.slot_index),
      );
    const stackSlots: StackSlot[] = binderSlots.map((slot) => ({
      slotId: String(slot.id),
      cardId: slot.card_id === null ? null : String(slot.card_id),
      variant: slot.variant === null ? null : String(slot.variant),
    }));
    const plan = planStackOn(stackSlots);
    const cleared = new Set(plan.clears);
    for (const slot of binderSlots) {
      if (!cleared.has(String(slot.id))) continue;
      slot.card_id = null;
      slot.variant = null;
      slot.condition = null;
    }
    for (const own of plan.ownVariants) {
      const key = keyOf(own.cardId, own.variant);
      if (rowFor.has(key)) continue;
      const created: RawRow = {
        card_id: own.cardId,
        variant: own.variant,
        quantity_owned: 1,
        has_spares: 0,
      };
      collection.push(created);
      rowFor.set(key, created);
    }
  }

  for (const slot of slots) slot.quantity = 1;
  for (const row of collection) row.quantity_owned = 1;

  const binders: RawRow[] = data.binders.map((binder) => {
    const repaired = repairBinderName(String(binder.name));
    return repaired === null ? { ...binder } : { ...binder, name: repaired };
  });

  return { ...data, binders, slots, collection };
}
