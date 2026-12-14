import { locate } from '../binder/moveText';
import type { PocketKey } from './pockets';
import type { SpeciesIndex } from './species';

export interface TemplatePocket {
  slotId: string;
  /** Binder-wide page-then-slot index. */
  ordinal: number;
  key: PocketKey;
  /** Only meaningful for dex pockets; comes from slots.card_id. */
  chaseCardId: string | null;
  /** The card the user last acknowledged in this pocket; not ownership. */
  seenCardId: string | null;
}

export interface OwnedLookup {
  /** variant null = any variant. */
  owns(cardId: string, variant: string | null): boolean;
}

export function ownedLookupFrom(rows: readonly { cardId: string; variant: string }[]): OwnedLookup {
  const variantsByCard = new Map<string, Set<string>>();
  for (const row of rows) {
    const variants = variantsByCard.get(row.cardId) ?? new Set<string>();
    variants.add(row.variant);
    variantsByCard.set(row.cardId, variants);
  }
  return {
    owns(cardId, variant) {
      const variants = variantsByCard.get(cardId);
      if (!variants) return false;
      return variant === null ? variants.size > 0 : variants.has(variant);
    },
  };
}

export function desiredCardId(
  pocket: TemplatePocket,
  owned: OwnedLookup,
  species: SpeciesIndex,
): string | null {
  const { key } = pocket;
  if (key.kind === 'none') return null;
  if (key.kind === 'card') return owned.owns(key.cardId, key.variant) ? key.cardId : null;

  if (pocket.chaseCardId !== null && owned.owns(pocket.chaseCardId, null)) {
    return pocket.chaseCardId;
  }
  const speciesCardIds = species.cardIdsByDex.get(key.dex) ?? [];
  // Keeping the acknowledged card stops the pocket silently switching when an earlier print is ticked.
  if (
    pocket.seenCardId !== null &&
    owned.owns(pocket.seenCardId, null) &&
    speciesCardIds.includes(pocket.seenCardId)
  ) {
    return pocket.seenCardId;
  }
  return speciesCardIds.find((cardId) => owned.owns(cardId, null)) ?? null;
}

export type PendingEntry =
  | { kind: 'putIn' | 'takeOut'; slotId: string; ordinal: number; cardId: string }
  | {
      kind: 'swap';
      slotId: string;
      ordinal: number;
      cardId: string;
      previousCardId: string;
      isChase: boolean;
    };

export function pendingEntries(
  pockets: readonly TemplatePocket[],
  owned: OwnedLookup,
  species: SpeciesIndex,
): PendingEntry[] {
  const entries: PendingEntry[] = [];
  for (const pocket of pockets) {
    const desired = desiredCardId(pocket, owned, species);
    const seen = pocket.seenCardId;
    if (desired === seen) continue;
    const { slotId, ordinal } = pocket;
    if (seen === null && desired !== null) {
      entries.push({ kind: 'putIn', slotId, ordinal, cardId: desired });
    } else if (desired === null && seen !== null) {
      entries.push({ kind: 'takeOut', slotId, ordinal, cardId: seen });
    } else if (desired !== null && seen !== null) {
      entries.push({
        kind: 'swap',
        slotId,
        ordinal,
        cardId: desired,
        previousCardId: seen,
        isChase: desired === pocket.chaseCardId,
      });
    }
  }
  return entries.sort((a, b) => a.ordinal - b.ordinal);
}

export function pendingEntryText(
  entry: PendingEntry,
  cardName: (id: string) => string,
  slotsPerPage: number,
): string {
  const where = locate(entry.ordinal, slotsPerPage);
  switch (entry.kind) {
    case 'putIn':
      return `Put ${cardName(entry.cardId)} in ${where}`;
    case 'takeOut':
      return `Take ${cardName(entry.cardId)} out of ${where}`;
    case 'swap':
      return entry.isChase
        ? `Swap in your chase card ${cardName(entry.cardId)} at ${where}`
        : `Swap ${cardName(entry.previousCardId)} for ${cardName(entry.cardId)} at ${where}`;
  }
}
