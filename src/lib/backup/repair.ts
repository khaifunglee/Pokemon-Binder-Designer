import { MAX_COPIES } from '../binder/limits';
import { cleanBinderName } from '../binder/names';
import { hasDeceptiveCharacters } from '../text';

/**
 * One-off repair of rows written before the 999-copy cap and the binder name
 * cleaning existed. Such rows fail the backup self-check, which would block
 * every backup and restore. Pockets are split rather than capped so no placed
 * copy is lost; owned counts are a single number, so they are capped.
 */

export interface RepairSlot {
  slotId: string;
  pageIndex: number;
  slotIndex: number;
  cardId: string | null;
  variant: string | null;
  quantity: number;
  condition: string | null;
}

export interface RepairBinderSlots {
  binderId: string;
  slotsPerPage: number;
  slots: RepairSlot[];
}

export interface RepairInput {
  binderNames: { id: string; name: string }[];
  binderSlots: RepairBinderSlots[];
  collection: { cardId: string; variant: string; quantityOwned: number }[];
}

export interface PocketContents {
  cardId: string;
  variant: string | null;
  quantity: number;
  condition: string | null;
}

export interface NewPagesPlan {
  binderId: string;
  pageCount: number;
  /** pageOffset 0 is the first page added after the binder's last page. */
  fills: (PocketContents & { pageOffset: number; slotIndex: number })[];
}

export interface RepairPlan {
  slotQuantities: { slotId: string; quantity: number }[];
  /** Existing empty pockets that receive overflow copies. */
  fills: (PocketContents & { slotId: string })[];
  newPages: NewPagesPlan[];
  collectionCaps: { cardId: string; variant: string }[];
  renames: { binderId: string; name: string }[];
  /** Pockets over the cap that were split. */
  pocketsSplit: number;
}

export interface RepairCounts {
  pocketsSplit: number;
  ownedCapped: number;
  namesCleaned: number;
}

const FALLBACK_BINDER_NAME = 'Binder';

function overflowChunks(quantity: number): number[] {
  const chunks: number[] = [];
  let remaining = quantity - MAX_COPIES;
  while (remaining > 0) {
    const chunk = Math.min(remaining, MAX_COPIES);
    chunks.push(chunk);
    remaining -= chunk;
  }
  return chunks;
}

function planBinderSlots(binder: RepairBinderSlots, plan: RepairPlan): void {
  const ordered = [...binder.slots].sort(
    (a, b) => a.pageIndex - b.pageIndex || a.slotIndex - b.slotIndex,
  );
  const used = new Set<string>();
  const newFills: NewPagesPlan['fills'] = [];

  ordered.forEach((source, position) => {
    if (source.cardId === null || source.quantity <= MAX_COPIES) return;
    plan.slotQuantities.push({ slotId: source.slotId, quantity: MAX_COPIES });
    plan.pocketsSplit += 1;

    const contents = { cardId: source.cardId, variant: source.variant, condition: source.condition };
    let searchFrom = position + 1;
    for (const quantity of overflowChunks(source.quantity)) {
      // Empties before the source stay free: copies land after the pocket they came from.
      let target: RepairSlot | undefined;
      while (searchFrom < ordered.length && !target) {
        const candidate = ordered[searchFrom];
        searchFrom += 1;
        if (candidate.cardId === null && !used.has(candidate.slotId)) target = candidate;
      }
      if (target) {
        used.add(target.slotId);
        plan.fills.push({ slotId: target.slotId, ...contents, quantity });
      } else {
        const index = newFills.length;
        newFills.push({
          pageOffset: Math.floor(index / binder.slotsPerPage),
          slotIndex: index % binder.slotsPerPage,
          ...contents,
          quantity,
        });
      }
    }
  });

  if (newFills.length > 0) {
    plan.newPages.push({
      binderId: binder.binderId,
      pageCount: Math.ceil(newFills.length / binder.slotsPerPage),
      fills: newFills,
    });
  }
}

export function planRepair(input: RepairInput): RepairPlan {
  const plan: RepairPlan = {
    slotQuantities: [],
    fills: [],
    newPages: [],
    collectionCaps: [],
    renames: [],
    pocketsSplit: 0,
  };

  for (const binder of input.binderSlots) planBinderSlots(binder, plan);

  for (const row of input.collection) {
    if (row.quantityOwned > MAX_COPIES) {
      plan.collectionCaps.push({ cardId: row.cardId, variant: row.variant });
    }
  }

  for (const binder of input.binderNames) {
    if (!hasDeceptiveCharacters(binder.name)) continue;
    const cleaned = cleanBinderName(binder.name);
    plan.renames.push({ binderId: binder.id, name: cleaned.length > 0 ? cleaned : FALLBACK_BINDER_NAME });
  }

  return plan;
}

export function isEmptyRepairPlan(plan: RepairPlan): boolean {
  return (
    plan.slotQuantities.length === 0 &&
    plan.fills.length === 0 &&
    plan.newPages.length === 0 &&
    plan.collectionCaps.length === 0 &&
    plan.renames.length === 0
  );
}

/** Alert text after a startup repair, or null when nothing changed. */
export function repairMessage(counts: RepairCounts): string | null {
  const parts: string[] = [];
  const { pocketsSplit, ownedCapped, namesCleaned } = counts;
  if (pocketsSplit > 0) {
    parts.push(
      pocketsSplit === 1
        ? '1 pocket over 999 copies was split'
        : `${pocketsSplit} pockets over 999 copies were split`,
    );
  }
  if (ownedCapped > 0) {
    parts.push(
      ownedCapped === 1
        ? '1 owned count was capped at 999'
        : `${ownedCapped} owned counts were capped at 999`,
    );
  }
  if (namesCleaned > 0) {
    parts.push(
      namesCleaned === 1
        ? '1 binder name had hidden characters removed'
        : `${namesCleaned} binder names had hidden characters removed`,
    );
  }
  if (parts.length === 0) return null;
  return `Some data was adjusted to fit the app's limits: ${parts.join(', ')}.`;
}
