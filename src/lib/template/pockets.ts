import { compareCollectorNumbers } from '../binder/sort';
import { artistKey, cardHasArtist } from './artists';
import type { TemplateExtra, TemplateScope } from './scope';
import { compareEarliestPrintFirst, type SpeciesCard, type SpeciesIndex } from './species';

/**
 * Identity of a template pocket. `variant: null` means any variant counts (complete set,
 * artist). `none` is a pocket whose card was lost on restore.
 */
export type PocketKey =
  | { kind: 'card'; cardId: string; variant: string | null }
  | { kind: 'dex'; dex: number }
  | { kind: 'none' };

export interface ScopeCard extends SpeciesCard {
  variants: string[];
  illustrator: string | null;
}

// Unique per pocket except 'none', which callers must treat as matching nothing.
export function pocketKeyId(key: PocketKey): string {
  if (key.kind === 'card') return `c:${key.cardId}:${key.variant ?? '*'}`;
  if (key.kind === 'dex') return `d:${key.dex}`;
  return 'none';
}

export function slotToPocketKey(
  slot: { cardId: string | null; variant: string | null; dexNumber: number | null },
  scopeType: TemplateScope['type'],
): PocketKey {
  if (scopeType === 'pokedex') {
    return slot.dexNumber !== null ? { kind: 'dex', dex: slot.dexNumber } : { kind: 'none' };
  }
  return slot.cardId !== null
    ? { kind: 'card', cardId: slot.cardId, variant: slot.variant }
    : { kind: 'none' };
}

function byCollectorNumber(a: ScopeCard, b: ScopeCard): number {
  return compareCollectorNumbers(a.number, b.number);
}

export function naturalPocketKeys(
  scope: TemplateScope,
  cards: readonly ScopeCard[],
  species: SpeciesIndex,
): PocketKey[] {
  if (scope.type === 'set') {
    const setCards = cards.filter((card) => card.setId === scope.setId).sort(byCollectorNumber);
    if (scope.mode === 'complete') {
      return setCards.map((card) => ({ kind: 'card', cardId: card.id, variant: null }));
    }
    return setCards.flatMap((card): PocketKey[] =>
      card.variants.length === 0
        ? [{ kind: 'card', cardId: card.id, variant: null }]
        : card.variants.map((variant) => ({ kind: 'card', cardId: card.id, variant })),
    );
  }

  if (scope.type === 'pokedex') {
    const keys: PocketKey[] = [];
    for (let dex = scope.from; dex <= scope.to; dex++) {
      if ((species.cardIdsByDex.get(dex)?.length ?? 0) > 0) keys.push({ kind: 'dex', dex });
    }
    return keys;
  }

  if (scope.type === 'pokemon') {
    // cardIdsByDex is already earliest print first. A card id missing from `cards` is skipped.
    const cardsById = new Map(cards.map((card) => [card.id, card]));
    return (species.cardIdsByDex.get(scope.dex) ?? []).flatMap((cardId): PocketKey[] => {
      const card = cardsById.get(cardId);
      if (!card) return [];
      if (scope.mode === 'complete' || card.variants.length === 0) {
        return [{ kind: 'card', cardId, variant: null }];
      }
      return card.variants.map((variant) => ({ kind: 'card', cardId, variant }));
    });
  }

  const key = artistKey(scope.artist);
  return cards
    .filter((card) => cardHasArtist(card.illustrator, key))
    .sort(compareEarliestPrintFirst)
    .map((card) => ({ kind: 'card', cardId: card.id, variant: null }));
}

/** Hand-added cards go after the in-scope pockets; one already present adds nothing. */
export function withExtras(
  natural: readonly PocketKey[],
  extras: readonly TemplateExtra[],
): PocketKey[] {
  const result = [...natural];
  const seen = new Set(result.map(pocketKeyId));
  for (const extra of extras) {
    const key: PocketKey = { kind: 'card', cardId: extra.cardId, variant: extra.variant };
    const id = pocketKeyId(key);
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(key);
  }
  return result;
}

// 'none' never matches, so a lost pocket is never counted as covering a natural key.
function existingIdSet(existing: readonly PocketKey[]): Set<string> {
  return new Set(existing.filter((key) => key.kind !== 'none').map(pocketKeyId));
}

/** New keys go at the end of the binder, so existing pocket positions never shift. */
export function missingPocketKeys(
  existing: readonly PocketKey[],
  natural: readonly PocketKey[],
): PocketKey[] {
  const existingIds = existingIdSet(existing);
  return natural.filter((key) => !existingIds.has(pocketKeyId(key)));
}

export function outOfScopeIndexes(
  existing: readonly PocketKey[],
  natural: readonly PocketKey[],
): Set<number> {
  const naturalIds = new Set(natural.map(pocketKeyId));
  const indexes = new Set<number>();
  existing.forEach((key, index) => {
    if (key.kind === 'none' || !naturalIds.has(pocketKeyId(key))) indexes.add(index);
  });
  return indexes;
}
