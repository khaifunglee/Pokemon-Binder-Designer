import { openTestDb, type TestDb } from './helpers/nodeSqliteDb';
import { computeMovePlan } from '../movePlan';
import { applyOrganizePlan } from '../organize';
import { SORT_STRATEGIES, type BinderLayout } from '../schema';
import type { Instruction } from '../../lib/binder/diff';
import { defaultGroupOrder, GROUPED_STRATEGIES } from '../../lib/binder/groupKeys';

/**
 * The move list is what the user does to the real binder, Apply is what the app
 * stores. After both, the two must be the same binder, for every sort.
 */

jest.mock('expo-crypto', () => {
  let n = 0;
  return { randomUUID: () => `uuid-${++n}` };
});

const SEED = 20261229;
const CASES_PER_LAYOUT = 20;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Random = () => number;
const int = (random: Random, n: number) => Math.floor(random() * n);
const pick = <T,>(random: Random, items: readonly T[]): T => items[int(random, items.length)];

function shuffled<T>(items: readonly T[], random: Random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = int(random, i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const SETS = [
  { id: 'A', releaseDate: '2020-01-01' },
  { id: 'B', releaseDate: '2021-01-01' },
  { id: 'C', releaseDate: '2021-01-01' },
  { id: 'P', releaseDate: '' },
];
const NUMBERS = ['1', '2', '25', '25a', 'TG12', 'GG01'];
const CARD_IDS = SETS.flatMap((set) => NUMBERS.map((number) => `${set.id}-${number}`));
const cardName = (cardId: string) => `Card ${cardId}`;

function seedRandomCatalogue(t: TestDb, random: Random): void {
  const insertSet = t.raw.prepare(
    `INSERT INTO sets (id, name, series, printed_total, total, release_date) VALUES (?, ?, 'S', 1, 1, ?)`,
  );
  for (const set of SETS) insertSet.run(set.id, set.id, set.releaseDate);
  const insertCard = t.raw.prepare(
    `INSERT INTO cards (id, name, set_id, number, supertype, types, national_pokedex_numbers, rarity,
                        image_small_uri, colour_override, variants)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '["normal","holofoil"]')`,
  );
  const insertReading = t.raw.prepare(
    `INSERT INTO card_colours (card_id, image_uri, algorithm_version, status, art_group, hue, lightness, computed_at)
     VALUES (?, 'https://img', 1, ?, ?, ?, ?, 1)`,
  );
  for (const id of CARD_IDS) {
    const [setId, number] = id.split('-');
    insertCard.run(
      id,
      cardName(id),
      setId,
      number,
      pick(random, ['Pokémon', 'Pokémon', 'Pokémon', 'Trainer', 'Energy']),
      JSON.stringify(pick(random, [[], ['Grass'], ['Fire'], ['Water']])),
      JSON.stringify(pick(random, [[], [1], [25], [133]])),
      pick(random, [null, 'Common', 'Rare', 'Double rare', 'Ultra Rare', 'Illustration rare']),
      pick(random, [null, 'https://img', 'https://img']),
      pick(random, [null, null, null, 'blue']),
    );
    const reading = pick(random, ['none', 'no-image', 'red', 'blue', 'grey']);
    if (reading === 'none') continue;
    if (reading === 'no-image') insertReading.run(id, 'no-image', null, null, null);
    else {
      const hue = reading === 'grey' ? null : pick(random, [5, 200, 350]);
      insertReading.run(id, 'measured', reading, hue, pick(random, [0.3, 0.7]));
    }
  }
}

const SLOTS_PER_PAGE: Partial<Record<BinderLayout, number>> = { '2x2': 4, '3x3': 9, '4x3': 12 };

interface Pocket {
  cardId: string;
  variant: string | null;
  condition: string | null;
}

/**
 * A binder with gaps, trailing empty pages and repeated prints. Each pocket draws from a
 * small hand of cards, so duplicates that differ only in variant or condition are common.
 */
function seedRandomBinder(t: TestDb, id: string, layout: BinderLayout, random: Random): void {
  const size = SLOTS_PER_PAGE[layout]!;
  const groupOrder = Object.fromEntries(
    GROUPED_STRATEGIES.map((s) => [s, shuffled(defaultGroupOrder(s), random)]),
  );
  t.raw
    .prepare(
      `INSERT INTO binders (id, name, layout, sort_strategy, variant_stacking, group_order, created_at, updated_at)
       VALUES (?, ?, ?, 'custom', 0, ?, 0, 0)`,
    )
    .run(id, id, layout, random() < 0.5 ? JSON.stringify(groupOrder) : null);
  const page = t.raw.prepare('INSERT INTO pages (id, binder_id, page_index) VALUES (?, ?, ?)');
  const slot = t.raw.prepare(
    'INSERT INTO slots (id, page_id, slot_index, card_id, variant, condition) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const hand = shuffled(CARD_IDS, random).slice(0, 3 + int(random, 14));
  const density = pick(random, [0.3, 0.7, 1]);
  const usedPages = 1 + int(random, 3);
  const pageCount = usedPages + int(random, 3);
  for (let p = 0; p < pageCount; p++) {
    page.run(`${id}-p${p}`, id, p);
    for (let s = 0; s < size; s++) {
      const filled = p < usedPages && random() < density;
      slot.run(
        `${id}-p${p}-s${s}`,
        `${id}-p${p}`,
        s,
        filled ? pick(random, hand) : null,
        filled ? pick(random, [null, 'normal', 'holofoil']) : null,
        filled ? pick(random, [null, 'NM', 'LP']) : null,
      );
    }
  }
}

function readPockets(t: TestDb, binderId: string): (Pocket | null)[] {
  return t.raw
    .prepare(
      `SELECT s.card_id AS cardId, s.variant AS variant, s.condition AS condition
       FROM slots s JOIN pages p ON p.id = s.page_id
       WHERE p.binder_id = ? ORDER BY p.page_index, s.slot_index`,
    )
    .all(binderId)
    .map((row) => {
      const { cardId, variant, condition } = row as unknown as Pocket;
      return cardId === null ? null : { cardId, variant, condition };
    });
}

/** Does with the pockets what the instructions tell a person to do, refusing anything impossible. */
function follow(pockets: (Pocket | null)[], instructions: Instruction[]): (Pocket | null)[] {
  const binder = [...pockets];
  const take = (from: number): Pocket => {
    const card = binder[from];
    if (!card) throw new Error(`pocket ${from} is empty but named as a source`);
    binder[from] = null;
    return card;
  };
  const put = (to: number, card: Pocket) => {
    if (binder[to] !== null) throw new Error(`pocket ${to} is full or does not exist`);
    binder[to] = card;
  };
  const rotate = (ring: number[]) => {
    const cards = ring.map(take);
    ring.forEach((_, i) => put(ring[(i + 1) % ring.length], cards[i]));
  };
  for (const instruction of instructions) {
    switch (instruction.kind) {
      case 'place':
        put(instruction.to, take(instruction.from));
        break;
      case 'shift': {
        const { fromStart, fromEnd, offset } = instruction;
        for (let i = 0; i <= fromEnd - fromStart; i++) {
          const from = offset === 1 ? fromEnd - i : fromStart + i;
          put(from + offset, take(from));
        }
        break;
      }
      case 'swap':
        rotate([instruction.a, instruction.b]);
        break;
      case 'swapCycle':
        rotate(instruction.ring);
        break;
    }
  }
  return binder;
}

const cardsIn = (pockets: (Pocket | null)[]): string[] =>
  pockets
    .filter((p): p is Pocket => p !== null)
    .map((p) => `${p.cardId}|${p.variant}|${p.condition}`)
    .sort();

const SORTS = SORT_STRATEGIES.filter((s) => s !== 'custom');
const LAYOUTS = ['2x2', '3x3', '4x3'] as const;

/** One random stream per case: every sort gets the same binders and a failure replays alone. */
function seedCase(t: TestDb, binderId: string, layout: BinderLayout, index: number): void {
  seedRandomBinder(t, binderId, layout, mulberry32(SEED + SLOTS_PER_PAGE[layout]! * 1000 + index));
}

let t: TestDb;
beforeAll(() => {
  t = openTestDb();
  seedRandomCatalogue(t, mulberry32(SEED));
});
afterAll(() => t.close());

describe.each(SORTS)('%s', (strategy) => {
  it.each(LAYOUTS)(
    'following the move list gives what Apply stores, on random %s binders',
    async (layout) => {
      const slotsPerPage = SLOTS_PER_PAGE[layout]!;
      for (let index = 0; index < CASES_PER_LAYOUT; index++) {
        const binderId = `${strategy}-${layout}-${index}`;
        seedCase(t, binderId, layout, index);
        try {
          const before = readPockets(t, binderId);
          const result = await computeMovePlan(t.db, binderId, strategy);

          before.forEach((pocket, ordinal) => {
            expect(result.nameByOrdinal.get(ordinal)).toBe(pocket ? cardName(pocket.cardId) : undefined);
          });
          const added = Array<null>(result.pagesToAdd * slotsPerPage).fill(null);
          const byHand = follow([...before, ...added], result.instructions);

          expect(applyOrganizePlan(t.db, result.plan).status).toBe('applied');
          const stored = readPockets(t, binderId);

          expect(stored).toEqual(byHand);
          expect(cardsIn(stored)).toEqual(cardsIn(before));
        } catch (error) {
          throw new Error(`seed ${SEED} ${strategy} ${layout} case ${index}: ${(error as Error).message}`);
        }
      }
    },
  );
});

// Guards the generator: a shape that never comes up is a shape that is not tested.
it('the random binders need every kind of instruction, and some need more pages', async () => {
  const expected = ['added pages', 'place', 'shift -1', 'shift 1', 'swap', 'swapCycle'];
  const seen = new Set<string>();
  for (const strategy of SORTS) {
    for (const layout of LAYOUTS) {
      for (let index = 0; index < CASES_PER_LAYOUT; index++) {
        const binderId = `shapes-${strategy}-${layout}-${index}`;
        seedCase(t, binderId, layout, index);
        const { instructions, pagesToAdd } = await computeMovePlan(t.db, binderId, strategy);
        for (const i of instructions) seen.add(i.kind === 'shift' ? `shift ${i.offset}` : i.kind);
        if (pagesToAdd > 0) seen.add('added pages');
        if (seen.size === expected.length) break;
      }
    }
  }
  expect([...seen].sort()).toEqual(expected);
});
