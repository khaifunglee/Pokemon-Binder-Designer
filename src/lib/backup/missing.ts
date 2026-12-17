import { stripDeceptiveCharacters, truncateText } from '../text';
import type { RestoreData } from "./validate";

export interface MissingCards {
  cardCount: number;
  setNames: string[];
}

const MAX_NAMED_SETS = 3;
const MAX_FILE_SET_NAME_LENGTH = 40;

/**
 * The file's set name is untrusted text shown in an Alert, so it can't carry
 * line breaks or bidi tricks, and is kept short enough that it can't pose as
 * a message of its own.
 */
function fileSetName(name: string): string {
  const clean = stripDeceptiveCharacters(name).trim();
  const cut = truncateText(clean, MAX_FILE_SET_NAME_LENGTH);
  return cut.length < clean.length ? `${cut}…` : cut;
}

/** Every card id the restore would write, including template pockets' seen cards. */
export function restoredCardIds(restore: RestoreData): Set<string> {
  const ids = new Set<string>();
  for (const slot of restore.slots) {
    if (slot.cardId != null) ids.add(slot.cardId);
    if (slot.seenCardId != null) ids.add(slot.seenCardId);
  }
  for (const row of restore.collection) ids.add(row.cardId);
  for (const row of restore.manualVariants) ids.add(row.cardId);
  for (const row of restore.colourOverrides) ids.add(row.cardId);
  return ids;
}

/**
 * Restoring a card the catalogue lacks would break foreign keys, so unknown cards are
 * stripped (pockets stay, empty) and reported instead. Does not mutate `restore`.
 * Sets are named from `localSetNames` (this device's `sets` table) when it has the id.
 */
export function partitionForCatalogue(
  restore: RestoreData,
  knownCardIds: ReadonlySet<string>,
  localSetNames: ReadonlyMap<string, string> = new Map(),
): { restore: RestoreData; missing: MissingCards } {
  const unknown = new Set<string>();
  const noteUnknown = (cardId: string): boolean => {
    if (knownCardIds.has(cardId)) return false;
    unknown.add(cardId);
    return true;
  };

  const slots = restore.slots.map((slot) => {
    // Cleared first so a pocket's unknown seen card is reported even when its card is known.
    const seenCardId =
      slot.seenCardId != null && noteUnknown(slot.seenCardId) ? null : slot.seenCardId;
    if (slot.cardId != null && noteUnknown(slot.cardId)) {
      // dex_number stays: a template pocket is still that Pokédex pocket without the card. A
      // known seen card stays too: it is what is physically in the pocket, not the chase card.
      return { ...slot, cardId: null, variant: null, condition: null, seenCardId: seenCardId ?? null };
    }
    return { ...slot, seenCardId };
  });
  const collection = restore.collection.filter(
    (row) => !noteUnknown(row.cardId),
  );
  const manualVariants = restore.manualVariants.filter(
    (row) => !noteUnknown(row.cardId),
  );
  const colourOverrides = restore.colourOverrides.filter(
    (row) => !noteUnknown(row.cardId),
  );

  const setNames = restore.sets
    .filter((set) => set.cardIds.some((cardId) => unknown.has(cardId)))
    .map((set) => localSetNames.get(set.id) ?? fileSetName(set.name))
    .filter((name) => name !== '')
    .sort();

  return {
    restore: { ...restore, slots, collection, manualVariants, colourOverrides },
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
