import type { GridPocket } from "../../binders/PageGrid";
import { tourCardImageUri, type TourCardId } from "./tourCardImages";

interface SampleCard {
  id: TourCardId;
  name: string;
  number: string;
}

/** The six special/illustration rares shown on collection pages, in display order. */
const COLLECTION_CARDS: readonly SampleCard[] = [
  { id: "me02.5-276", name: "Pikachu ex", number: "276" },
  { id: "me02-125", name: "Mega Charizard X ex", number: "125" },
  { id: "sv06-188", name: "Eevee", number: "188" },
  { id: "me02.5-284", name: "Mega Gengar ex", number: "284" },
  { id: "30th-152", name: "Mew ex", number: "152" },
  { id: "sv03.5-166", name: "Bulbasaur", number: "166" },
];

/** Base Set cards 1-9: the template page, and filler for pages that need more cards. */
export const BASE_SET_CARDS: readonly SampleCard[] = [
  { id: "base1-1", name: "Alakazam", number: "1" },
  { id: "base1-2", name: "Blastoise", number: "2" },
  { id: "base1-3", name: "Chansey", number: "3" },
  { id: "base1-4", name: "Charizard", number: "4" },
  { id: "base1-5", name: "Clefairy", number: "5" },
  { id: "base1-6", name: "Gyarados", number: "6" },
  { id: "base1-7", name: "Hitmonchan", number: "7" },
  { id: "base1-8", name: "Machamp", number: "8" },
  { id: "base1-9", name: "Magneton", number: "9" },
];

/** Collection cards first, then Base Set cards: a page that has more than six cards uses this. */
const FILLED_PAGE_CARDS: readonly SampleCard[] = [
  ...COLLECTION_CARDS,
  ...BASE_SET_CARDS,
];

function pocket(
  index: number,
  card: SampleCard,
  overrides: Partial<GridPocket> = {},
): GridPocket {
  const imageUri = tourCardImageUri(card.id);
  return {
    slot: { id: `sample-${index}`, cardId: card.id, variant: null },
    imageSmallUri: imageUri,
    imageLargeUri: imageUri,
    cardName: card.name,
    cardNumber: card.number,
    badges: [],
    ...overrides,
  };
}

function emptyPocket(index: number): GridPocket {
  return {
    slot: { id: `sample-${index}`, cardId: null, variant: null },
    imageSmallUri: null,
    imageLargeUri: null,
    cardName: null,
    cardNumber: null,
    badges: [],
  };
}

/** A 3x3 collection page: the six cards you placed, then empty pockets. */
export function collectionPage(): GridPocket[] {
  return Array.from({ length: 9 }, (_, i) =>
    i < COLLECTION_CARDS.length
      ? pocket(i, COLLECTION_CARDS[i])
      : emptyPocket(i),
  );
}

/** A 3x3 template page (Base Set 1-9): owned cards in colour, missing ones in black and white. */
export function templatePage(): GridPocket[] {
  const owned = new Set([0, 2, 3, 6, 7]);
  return BASE_SET_CARDS.map((card, i) =>
    pocket(i, card, {
      template: {
        filled: owned.has(i),
        outOfScope: false,
        placeholderText: null,
      },
    }),
  );
}

/** A 3x3 page with every pocket filled. */
export function fullPage(): GridPocket[] {
  return FILLED_PAGE_CARDS.slice(0, 9).map((card, i) => pocket(i, card));
}

export const EMPTY_POCKET_SLOT_ID = "sample-4";

/** A page with one empty pocket in the middle, for the add-card page. */
export function pageWithEmptyPocket(): GridPocket[] {
  return Array.from({ length: 9 }, (_, i) =>
    i === 4 ? emptyPocket(i) : pocket(i, FILLED_PAGE_CARDS[i]),
  );
}

/** Pocket width that fits `columns` pockets and their gaps in `width`, capped so grids stay small. */
export function pocketWidthFor(
  width: number,
  columns: number,
  gap: number,
  maxWidth: number,
): number {
  return Math.min(
    maxWidth,
    Math.floor((width - gap * (columns - 1)) / columns),
  );
}
