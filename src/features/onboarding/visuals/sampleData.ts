import type { GridPocket } from '../../binders/PageGrid';
import { CARD_ASPECT } from '../../binders/PageGrid';

/** Mock-ups use null image URIs, so every pocket shows the placeholder card face. */
const SAMPLE_NAMES = [
  'Pikachu',
  'Charizard',
  'Eevee',
  'Mewtwo',
  'Gengar',
  'Snorlax',
  'Bulbasaur',
  'Squirtle',
  'Lapras',
] as const;

function pocket(index: number, overrides: Partial<GridPocket> = {}): GridPocket {
  const name = SAMPLE_NAMES[index % SAMPLE_NAMES.length];
  return {
    slot: { id: `sample-${index}`, cardId: `sample-card-${index}`, variant: null },
    imageSmallUri: null,
    imageLargeUri: null,
    cardName: name,
    cardNumber: String(index + 1),
    badges: [],
    ...overrides,
  };
}

function emptyPocket(index: number): GridPocket {
  return pocket(index, {
    slot: { id: `sample-${index}`, cardId: null, variant: null },
    cardName: null,
    cardNumber: null,
  });
}

/** A 3x3 collection page: the cards you placed. */
export function collectionPage(): GridPocket[] {
  return Array.from({ length: 9 }, (_, i) => (i < 7 ? pocket(i) : emptyPocket(i)));
}

/** A 3x3 template page: owned cards in colour, missing ones in black and white. */
export function templatePage(): GridPocket[] {
  const owned = new Set([0, 2, 3, 6, 7]);
  return Array.from({ length: 9 }, (_, i) =>
    pocket(i, {
      template: { filled: owned.has(i), outOfScope: false, placeholderText: null },
    }),
  );
}

export const EMPTY_POCKET_SLOT_ID = 'sample-4';

/** A page with one empty pocket in the middle, for the add-card page. */
export function pageWithEmptyPocket(): GridPocket[] {
  return Array.from({ length: 9 }, (_, i) => (i === 4 ? emptyPocket(i) : pocket(i)));
}

/** Pocket width that fits `columns` pockets and their gaps in `width`, capped so grids stay small. */
export function pocketWidthFor(width: number, columns: number, gap: number, maxWidth: number): number {
  return Math.min(maxWidth, Math.floor((width - gap * (columns - 1)) / columns));
}

export function pocketHeightFor(pocketWidth: number): number {
  return pocketWidth / CARD_ASPECT;
}
