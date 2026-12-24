import { compareCollectorNumbers } from '../binder/sort';

export interface SpeciesCard {
  id: string;
  name: string;
  supertype: string;
  dexIds: number[];
  /** 'YYYY-MM-DD', or '' when unknown. */
  releaseDate: string;
  setId: string;
  number: string;
}

export interface SpeciesIndex {
  nameByDex: Map<number, string>;
  /** Card ids per dex number, earliest print first. */
  cardIdsByDex: Map<number, string[]>;
}

const POKEMON_SUPERTYPE = 'Pokémon';

/** Set and artist pockets are card pockets, which never consult the species index. */
export function emptySpeciesIndex(): SpeciesIndex {
  return { nameByDex: new Map(), cardIdsByDex: new Map() };
}

// Patterns are start- or end-anchored with no nested quantifiers, so a hostile card name
// cannot cause backtracking blow-up.
const OWNER_PREFIX = /^[^']{1,40}'s /;
const FORM_PREFIX = /^(?:Mega|M|Primal|Dark|Light|Shining|Alolan|Galarian|Hisuian|Paldean) /;
const MEGA_PREFIX = /^Mega /;
const SUFFIX_TOKEN = /[ -](?:ex|EX|GX|VMAX|VSTAR|V-UNION|V|LV\.X|BREAK|Prime|δ|☆|Star)$/;
const MEGA_FORM_LETTER = / [XY]$/;

/** Reduces a card name to the Pokémon species it shows ("Mega Golisopod ex" -> "Golisopod"). */
export function cleanSpeciesName(cardName: string): string {
  let name = cardName.replace(/\s+/g, ' ').trim();
  name = name.replace(OWNER_PREFIX, '');

  let previous: string;
  do {
    previous = name;
    name = name.replace(SUFFIX_TOKEN, '');
  } while (name !== previous);

  const isMega = MEGA_PREFIX.test(name);
  do {
    previous = name;
    name = name.replace(FORM_PREFIX, '');
  } while (name !== previous);

  // "Mega Charizard X" is Charizard; only strip the letter for Mega forms so other names are safe.
  if (isMega) {
    name = name.replace(MEGA_FORM_LETTER, '');
  }
  return name.trim();
}

export function compareEarliestPrintFirst(a: SpeciesCard, b: SpeciesCard): number {
  if (a.releaseDate !== b.releaseDate) {
    // Unknown dates sort after real ones.
    if (a.releaseDate === '') return 1;
    if (b.releaseDate === '') return -1;
    return a.releaseDate < b.releaseDate ? -1 : 1;
  }
  if (a.setId !== b.setId) return a.setId < b.setId ? -1 : 1;
  return compareCollectorNumbers(a.number, b.number);
}

export function buildSpeciesIndex(cards: readonly SpeciesCard[]): SpeciesIndex {
  // A repeated dex number would list the card twice under that species.
  const pokemonCards = cards
    .filter((card) => card.supertype === POKEMON_SUPERTYPE)
    .map((card) => ({ ...card, dexIds: [...new Set(card.dexIds)] }));

  // Cleaned name -> dex numbers seen on single-dex cards; used to place cards that
  // arrive with no dex numbers (e.g. set me06). Computed here, never persisted.
  const dexNumbersByCleanName = new Map<string, Set<number>>();
  const nameCountsByDex = new Map<number, Map<string, number>>();
  for (const card of pokemonCards) {
    if (card.dexIds.length !== 1) continue;
    const dexNumber = card.dexIds[0];
    const cleanName = cleanSpeciesName(card.name);

    const dexNumbers = dexNumbersByCleanName.get(cleanName) ?? new Set<number>();
    dexNumbers.add(dexNumber);
    dexNumbersByCleanName.set(cleanName, dexNumbers);

    const counts = nameCountsByDex.get(dexNumber) ?? new Map<string, number>();
    counts.set(cleanName, (counts.get(cleanName) ?? 0) + 1);
    nameCountsByDex.set(dexNumber, counts);
  }

  const cardsByDex = new Map<number, SpeciesCard[]>();
  for (const card of pokemonCards) {
    let dexNumbers = card.dexIds;
    if (dexNumbers.length === 0) {
      const borrowed = dexNumbersByCleanName.get(cleanSpeciesName(card.name));
      if (!borrowed || borrowed.size !== 1) continue;
      dexNumbers = [...borrowed];
    }
    for (const dexNumber of dexNumbers) {
      const list = cardsByDex.get(dexNumber) ?? [];
      list.push(card);
      cardsByDex.set(dexNumber, list);
    }
  }

  const cardIdsByDex = new Map<number, string[]>();
  for (const [dexNumber, list] of cardsByDex) {
    cardIdsByDex.set(dexNumber, [...list].sort(compareEarliestPrintFirst).map((card) => card.id));
  }

  const nameByDex = new Map<number, string>();
  for (const [dexNumber, counts] of nameCountsByDex) {
    let bestName = '';
    let bestCount = 0;
    for (const [name, count] of counts) {
      // Tie-break alphabetically so the result does not depend on card order.
      if (count > bestCount || (count === bestCount && name < bestName)) {
        bestName = name;
        bestCount = count;
      }
    }
    nameByDex.set(dexNumber, bestName);
  }

  return { nameByDex, cardIdsByDex };
}
