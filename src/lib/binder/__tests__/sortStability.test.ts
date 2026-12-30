import { SORT_STRATEGIES } from '../../../db/schema';
import { buildSequence } from '../organize';
import { sortEntries } from '../sort';
import type { SortableEntry } from '../sort';

/**
 * A sort must not depend on where the cards happened to be: two binders holding
 * the same cards in different pockets have to come out in the same order. Exact
 * duplicates (same set and number) may swap, so only the card ids are compared.
 */

const SEED = 20261229;
const SHUFFLES = 100;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const NUMBERS = ['1', '2', '10', '25', '25a', '25b', 'TG2', 'TG12', 'GG01', 'SV001', 'A', 'B', '?', '!'];

/** Two sets share a release date and two have none, so set id has to break ties. */
const SETS = [
  { setId: 'old', setReleaseDate: '2020/01/01' },
  { setId: 'twin-a', setReleaseDate: '2023/03/31' },
  { setId: 'twin-b', setReleaseDate: '2023/03/31' },
  { setId: 'undated-a', setReleaseDate: '' },
  { setId: 'undated-b', setReleaseDate: '' },
];

/**
 * Every set and number once. Names, dex numbers, rarities, types and colours
 * repeat on purpose, so most comparisons fall through to the tie-breakers.
 */
function distinctCards(): SortableEntry[] {
  const random = mulberry32(SEED);
  const pick = <T,>(items: T[]): T => items[Math.floor(random() * items.length)];
  return SETS.flatMap((set) =>
    NUMBERS.map((number): SortableEntry => {
      const cardId = `${set.setId}-${number}`;
      return {
        slotId: cardId,
        cardId,
        number,
        ...set,
        cardName: pick(['Eevee', 'Pikachu', 'Professor']),
        supertype: pick(['Pokémon', 'Pokémon', 'Trainer', 'Energy']),
        types: pick([[], ['Fire'], ['Water'], ['Unknown']]),
        nationalPokedexNumbers: pick([[], [25], [133], [133, 25]]),
        rarity: pick([null, 'Common', 'Rare', 'Ultra Rare', 'Illustration rare', 'Mystery']),
        colour: pick<NonNullable<SortableEntry['colour']>>([
          { group: 'red', hue: 5, lightness: 0.5 },
          { group: 'red', hue: 5, lightness: null },
          { group: 'red', hue: 350, lightness: 0.5 },
          { group: 'grey', hue: null, lightness: 0.4 },
          { group: 'pending', hue: null, lightness: null },
        ]),
      };
    }),
  );
}

/** The cards plus a second copy of some, as a binder with duplicate prints holds them. */
function withDuplicates(cards: SortableEntry[]): SortableEntry[] {
  return [...cards, ...cards.filter((_, i) => i % 7 === 0).map((c) => ({ ...c, slotId: `${c.slotId}-copy` }))];
}

function expectOneOrder(order: (entries: SortableEntry[]) => (string | null)[]): void {
  const entries = withDuplicates(distinctCards());
  const random = mulberry32(SEED + 1);
  const expected = order(entries);
  for (let run = 0; run < SHUFFLES; run++) {
    const actual = order(shuffled(entries, random));
    try {
      expect(actual).toEqual(expected);
    } catch (error) {
      throw new Error(`seed ${SEED} shuffle ${run}: ${(error as Error).message}`);
    }
  }
}

const SORTS = SORT_STRATEGIES.filter((s) => s !== 'custom');

describe.each(SORTS)('%s', (strategy) => {
  it('gives the same order whatever order distinct cards arrive in', () => {
    expectOneOrder((entries) => sortEntries(entries, strategy).map((e) => e.cardId));
  });

  it('gives the same pockets, page breaks included, whatever order they arrive in', () => {
    expectOneOrder((entries) =>
      buildSequence(entries, strategy, { slotsPerPage: 9 }).sequence.map((e) => e?.cardId ?? null),
    );
  });
});
