import type { RestoreData } from "./validate";

export interface MissingCards {
  cardCount: number;
  setNames: string[];
}

const MAX_NAMED_SETS = 3;

/**
 * Restoring a card the catalogue lacks would break foreign keys, so unknown cards are
 * stripped (pockets stay, empty) and reported instead. Does not mutate `restore`.
 */
export function partitionForCatalogue(
  restore: RestoreData,
  knownCardIds: ReadonlySet<string>,
): { restore: RestoreData; missing: MissingCards } {
  const unknown = new Set<string>();
  const noteUnknown = (cardId: string): boolean => {
    if (knownCardIds.has(cardId)) return false;
    unknown.add(cardId);
    return true;
  };

  const slots = restore.slots.map((slot) =>
    slot.cardId != null && noteUnknown(slot.cardId)
      ? { ...slot, cardId: null, variant: null, quantity: 1, condition: null }
      : slot,
  );
  const collection = restore.collection.filter(
    (row) => !noteUnknown(row.cardId),
  );
  const manualVariants = restore.manualVariants.filter(
    (row) => !noteUnknown(row.cardId),
  );

  const setNames = restore.sets
    .filter((set) => set.cardIds.some((cardId) => unknown.has(cardId)))
    .map((set) => set.name)
    .sort();

  return {
    restore: { ...restore, slots, collection, manualVariants },
    missing: { cardCount: unknown.size, setNames },
  };
}

function joinNames(names: string[]): string {
  if (names.length <= MAX_NAMED_SETS) {
    if (names.length === 1) return names[0];
    return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  }
  const rest = names.length - MAX_NAMED_SETS;
  const shown = names.slice(0, MAX_NAMED_SETS).join(", ");
  return `${shown} and ${rest} more ${rest === 1 ? "set" : "sets"}`;
}

export function missingCardsMessage(missing: MissingCards): string | null {
  if (missing.cardCount === 0) return null;
  const single = missing.cardCount === 1;
  const subject = `${missing.cardCount} ${single ? "card" : "cards"}`;
  const from =
    missing.setNames.length > 0 ? ` from ${joinNames(missing.setNames)}` : "";
  const verb = single ? "isn't" : "aren't";
  return `${subject}${from} ${verb} on this device yet. Restore this backup again after the catalogue syncs.`;
}
