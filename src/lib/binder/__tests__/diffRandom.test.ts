import { batchInstructions, computeMoves } from '../diff';
import type { DiffPocket, DiffStep, Instruction } from '../diff';

/**
 * Random layouts for the move engine. Both the raw steps and the batched
 * instructions the user reads are carried out by hand, independently of diff.ts.
 * The seed is fixed so a failure can be replayed.
 */

const SEED = 20261229;
const CASES = 500;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Layout {
  slotsPerPage: number;
  size: number;
  occupied: number[];
  /** target ordinal → ordinal holding the card now */
  targetSources: Map<number, number>;
}

function shuffled<T>(items: T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Uniform shuffles almost never produce runs of neighbours, so half the shapes
 * are built to make shifts (packing, opening a gap) and small swaps.
 */
function randomLayout(random: () => number): Layout {
  const int = (n: number) => Math.floor(random() * n);
  const slotsPerPage = [4, 9, 12][int(3)];
  const size = slotsPerPage * (1 + int(4));
  const ordinals = Array.from({ length: size }, (_, i) => i);
  const density = [0.2, 0.6, 0.9, 1][int(4)];
  let occupied = ordinals.filter(() => random() < density);
  let targets: number[];
  switch (int(5)) {
    case 0: // anywhere
      targets = shuffled(ordinals, random).slice(0, occupied.length);
      break;
    case 1: // pack to the front, keeping order: leftward shifts
      targets = occupied.map((_, i) => i);
      break;
    case 2: {
      // open a gap: a packed run moves right by one
      occupied = ordinals.slice(0, int(size));
      const gap = int(occupied.length + 1);
      targets = occupied.map((o) => (o >= gap ? o + 1 : o));
      break;
    }
    case 3: // one card jumps to another place in a packed run
    {
      occupied = ordinals.slice(0, int(size + 1));
      const order = [...occupied];
      if (order.length > 1) {
        const [moved] = order.splice(int(order.length), 1);
        order.splice(int(order.length + 1), 0, moved);
      }
      targets = occupied.map((source) => order.indexOf(source));
      break;
    }
    default: {
      // a few pairs trade places
      targets = [...occupied];
      for (let n = 0; n < 4 && targets.length > 1; n++) {
        const i = int(targets.length);
        const j = int(targets.length);
        [targets[i], targets[j]] = [targets[j], targets[i]];
      }
    }
  }
  return {
    slotsPerPage,
    size,
    occupied,
    targetSources: new Map(occupied.map((source, i) => [targets[i], source])),
  };
}

function diffPockets({ size, occupied }: Layout): DiffPocket[] {
  const filled = new Set(occupied);
  return Array.from({ length: size }, (_, ordinal) => ({ ordinal, occupied: filled.has(ordinal) }));
}

function fail(message: string): never {
  throw new Error(message);
}

/** A binder where each card is named after the pocket it started in. */
function hands(layout: Layout) {
  const pocket = new Map<number, number>(layout.occupied.map((o) => [o, o]));
  const touched = new Set<number>();
  const touch = (card: number) => {
    if (touched.has(card)) fail(`card from pocket ${card} is touched twice`);
    touched.add(card);
  };
  const take = (from: number): number => {
    const card = pocket.get(from);
    if (card === undefined) fail(`pocket ${from} is empty but named as a source`);
    pocket.delete(from);
    touch(card);
    return card;
  };
  const put = (to: number, card: number) => {
    if (to < 0 || to >= layout.size) fail(`pocket ${to} does not exist`);
    if (pocket.has(to)) fail(`pocket ${to} is already full`);
    pocket.set(to, card);
  };
  const move = (from: number, to: number) => put(to, take(from));
  /** ring[i]'s card goes to ring[i+1]: every card is lifted before any is put down. */
  const rotate = (ring: number[]) => {
    if (ring.length < 2) fail(`ring of ${ring.length}`);
    const cards = ring.map(take);
    ring.forEach((_, i) => put(ring[(i + 1) % ring.length], cards[i]));
  };
  const assertArrived = () => {
    if (pocket.size !== layout.targetSources.size) fail('the number of cards changed');
    for (const [target, source] of layout.targetSources) {
      if (pocket.get(target) !== source) {
        fail(`pocket ${target} should hold the card from ${source}, holds ${pocket.get(target)}`);
      }
    }
  };
  return { move, rotate, assertArrived, touched };
}

function followSteps(layout: Layout, steps: DiffStep[]): Set<number> {
  const binder = hands(layout);
  for (const step of steps) {
    if (step.kind === 'place') binder.move(step.from, step.to);
    else binder.rotate(step.ring);
  }
  binder.assertArrived();
  return binder.touched;
}

function followInstructions(layout: Layout, instructions: Instruction[]): Set<number> {
  const binder = hands(layout);
  const page = (ordinal: number) => Math.floor(ordinal / layout.slotsPerPage);
  for (const instruction of instructions) {
    switch (instruction.kind) {
      case 'place':
        binder.move(instruction.from, instruction.to);
        break;
      case 'shift': {
        const { fromStart, fromEnd, offset } = instruction;
        const ends = [fromStart, fromEnd, fromStart + offset, fromEnd + offset];
        if (fromEnd <= fromStart) fail(`shift ${fromStart}..${fromEnd} is not a run`);
        if (new Set(ends.map(page)).size !== 1) fail(`shift ${fromStart}..${fromEnd} leaves its page`);
        // Far end first, so nothing is overwritten.
        for (let i = 0; i <= fromEnd - fromStart; i++) {
          const from = offset === 1 ? fromEnd - i : fromStart + i;
          binder.move(from, from + offset);
        }
        break;
      }
      case 'swap':
        binder.rotate([instruction.a, instruction.b]);
        break;
      case 'swapCycle':
        binder.rotate(instruction.ring);
        break;
    }
  }
  binder.assertArrived();
  return binder.touched;
}

/** Runs `check` over every case and names the seed and case that broke. */
function forEachLayout(check: (layout: Layout) => void): void {
  const random = mulberry32(SEED);
  for (let index = 0; index < CASES; index++) {
    const layout = randomLayout(random);
    try {
      check(layout);
    } catch (error) {
      throw new Error(
        `seed ${SEED} case ${index}: ${(error as Error).message}\n` +
          JSON.stringify({ ...layout, targetSources: [...layout.targetSources] }),
      );
    }
  }
}

const movingCards = ({ targetSources }: Layout): number[] =>
  [...targetSources].filter(([target, source]) => target !== source).map(([, source]) => source);

const ascending = (values: Iterable<number>) => [...values].sort((a, b) => a - b);

describe(`move engine on ${CASES} random layouts`, () => {
  it('reaches the target by hand, one step at a time, touching only the cards that move', () => {
    forEachLayout((layout) => {
      const touched = followSteps(layout, computeMoves(diffPockets(layout), layout.targetSources));
      expect(ascending(touched)).toEqual(ascending(movingCards(layout)));
    });
  });

  it('reaches the target by following the batched instructions the user reads', () => {
    const seen = new Set<string>();
    forEachLayout((layout) => {
      const steps = computeMoves(diffPockets(layout), layout.targetSources);
      const instructions = batchInstructions(steps, layout.slotsPerPage);
      const touched = followInstructions(layout, instructions);
      expect(ascending(touched)).toEqual(ascending(movingCards(layout)));
      for (const i of instructions) seen.add(i.kind === 'shift' ? `shift ${i.offset}` : i.kind);
    });
    // Guards the generator: a shape that never comes up is a shape that is not tested.
    expect([...seen].sort()).toEqual(['place', 'shift -1', 'shift 1', 'swap', 'swapCycle']);
  });
});
