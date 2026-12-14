import type { OwnedLookup, TemplatePocket } from './ownership';
import type { PocketKey } from './pockets';

/** What a template pocket shows; owned state is read, never stored here. */
export interface TemplatePocketView {
  slotId: string;
  filled: boolean;
  /** Only card and dex pockets can be out of scope; `none` filler renders as plain empty. */
  outOfScope: boolean;
  /** The card whose face the pocket shows: in colour when filled, greyscale when missing. */
  imageCardId: string | null;
  /** Master-set pockets only, for the variant badge. */
  variant: string | null;
  /** Pokédex pocket with nothing to show: `#025 Pikachu`. */
  placeholderText: string | null;
}

export interface PocketViewContext {
  owned: OwnedLookup;
  /**
   * Dex pockets' shown card from the template state. Card pockets are read from `owned`
   * directly, so a toggle shows without reloading the state.
   */
  dexShownCardId: ReadonlyMap<string, string | null>;
  outOfScope: ReadonlySet<string>;
  speciesNameByDex: ReadonlyMap<number, string>;
}

export function dexPlaceholderText(dex: number, speciesName: string | undefined): string {
  const number = `#${String(dex).padStart(3, '0')}`;
  return speciesName ? `${number} ${speciesName}` : number;
}

export function templatePocketView(
  pocket: TemplatePocket,
  context: PocketViewContext,
): TemplatePocketView {
  const { key, slotId } = pocket;
  if (key.kind === 'none') {
    return {
      slotId,
      filled: false,
      outOfScope: false,
      imageCardId: null,
      variant: null,
      placeholderText: null,
    };
  }
  const outOfScope = context.outOfScope.has(slotId);

  if (key.kind === 'card') {
    return {
      slotId,
      filled: context.owned.owns(key.cardId, key.variant),
      outOfScope,
      imageCardId: key.cardId,
      variant: key.variant,
      placeholderText: null,
    };
  }

  const shown = context.dexShownCardId.get(slotId) ?? null;
  const imageCardId = shown ?? pocket.chaseCardId;
  return {
    slotId,
    filled: shown !== null,
    outOfScope,
    imageCardId,
    variant: null,
    placeholderText:
      imageCardId === null
        ? dexPlaceholderText(key.dex, context.speciesNameByDex.get(key.dex))
        : null,
  };
}

export type PocketTapAction =
  | { kind: 'none' }
  | { kind: 'species' }
  | { kind: 'toggle'; cardId: string; variant: string }
  | { kind: 'menu'; cardId: string; variants: string[] };

/**
 * A master pocket stands for one variant, so it toggles that one. Complete-set and artist
 * pockets stand for the card, so the user picks a variant when there are several.
 */
export function pocketTapAction(key: PocketKey, cardVariants: readonly string[]): PocketTapAction {
  if (key.kind === 'none') return { kind: 'none' };
  if (key.kind === 'dex') return { kind: 'species' };
  if (key.variant !== null) return { kind: 'toggle', cardId: key.cardId, variant: key.variant };
  // Same fallback the checklist uses for a card with no variant flags.
  const variants = cardVariants.length > 0 ? [...cardVariants] : ['normal'];
  if (variants.length === 1) return { kind: 'toggle', cardId: key.cardId, variant: variants[0] };
  return { kind: 'menu', cardId: key.cardId, variants };
}

export function toggleToastText(cardName: string, owned: boolean): string {
  return owned ? `${cardName} marked owned` : `${cardName} removed`;
}

/** Pages worth building view models for: the current one and its neighbours. */
export function visiblePageIndexes(currentPage: number, pageCount: number): number[] {
  if (pageCount <= 0) return [];
  const current = Math.max(0, Math.min(currentPage, pageCount - 1));
  const indexes: number[] = [];
  for (let page = Math.max(0, current - 1); page <= Math.min(pageCount - 1, current + 1); page++) {
    indexes.push(page);
  }
  return indexes;
}
