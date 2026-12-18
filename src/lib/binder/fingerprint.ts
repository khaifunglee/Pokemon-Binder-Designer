/**
 * A short, order-sensitive digest of a binder's pocket contents (spec 13). A saved
 * organize plan carries it, so applying the plan can tell whether the binder changed
 * since the plan was built. Only what a re-sort moves counts (card, variant, condition
 * per pocket, plus the pocket count), so a rename or theme change never makes a plan
 * stale. Pure: no React or DB imports.
 */

export interface FingerprintPocket {
  cardId: string;
  variant: string | null;
  condition: string | null;
}

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/** FNV-1a, 32-bit, over the string's UTF-16 code units. */
export function fnv1a32(text: string): number {
  let hash = FNV_OFFSET_BASIS;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, FNV_PRIME);
  }
  return hash >>> 0;
}

export function pocketFingerprint(pockets: readonly (FingerprintPocket | null)[]): string {
  // JSON keeps null apart from '' and can't be fooled by a separator inside an id.
  const canonical = JSON.stringify(
    pockets.map((pocket) => (pocket === null ? null : [pocket.cardId, pocket.variant, pocket.condition])),
  );
  // The count prefix makes an added or removed page change the value for certain.
  return `${pockets.length}:${fnv1a32(canonical).toString(16).padStart(8, '0')}`;
}

/** Everything a slot row holds that a template layout or re-order can change. */
export interface FingerprintSlot {
  slotId: string;
  cardId: string | null;
  variant: string | null;
  seenCardId: string | null;
  dexNumber: number | null;
}

/**
 * Like pocketFingerprint, but over every field of each slot in page/slot order, slot id
 * included. Template binders use it: their pockets are keyed by card, variant or Pokédex
 * number, and the acknowledged card (seen_card_id) moves with the pocket, so any of these
 * changing means a shown plan no longer describes the binder.
 */
export function slotFingerprint(slotsInOrder: readonly FingerprintSlot[]): string {
  const canonical = JSON.stringify(
    slotsInOrder.map((slot) => [slot.slotId, slot.cardId, slot.variant, slot.seenCardId, slot.dexNumber]),
  );
  return `${slotsInOrder.length}:${fnv1a32(canonical).toString(16).padStart(8, '0')}`;
}
