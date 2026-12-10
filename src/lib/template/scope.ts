import { isId, isShownText } from '../backup/fieldRules';

export type TemplateScope =
  | { type: 'set'; setId: string; mode: 'complete' | 'master' }
  | { type: 'pokedex'; from: number; to: number }
  | { type: 'artist'; artist: string };

export const GENERATIONS: readonly { gen: number; from: number; to: number }[] = [
  { gen: 1, from: 1, to: 151 },
  { gen: 2, from: 152, to: 251 },
  { gen: 3, from: 252, to: 386 },
  { gen: 4, from: 387, to: 493 },
  { gen: 5, from: 494, to: 649 },
  { gen: 6, from: 650, to: 721 },
  { gen: 7, from: 722, to: 809 },
  { gen: 8, from: 810, to: 905 },
  { gen: 9, from: 906, to: 1025 },
];

// Validator cap only, so a crafted backup can't hold absurd numbers; the UI limits to the catalogue's max.
export const MAX_DEX_NUMBER_ACCEPTED = 9999;
export const MAX_ARTIST_LENGTH = 100;

export function generationRange(firstGen: number, lastGen: number): { from: number; to: number } {
  const first = GENERATIONS.find((entry) => entry.gen === firstGen);
  const last = GENERATIONS.find((entry) => entry.gen === lastGen);
  if (!first || !last) throw new Error(`Unknown generation: ${firstGen}-${lastGen}`);
  if (firstGen > lastGen) throw new Error(`First generation ${firstGen} is after ${lastGen}`);
  return { from: first.from, to: last.to };
}

function isDexNumber(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= MAX_DEX_NUMBER_ACCEPTED
  );
}

function hasExactKeys(object: Record<string, unknown>, keys: string[]): boolean {
  // Own keys only: JSON.parse makes "__proto__" an own property, which must count as extra.
  const actual = Object.keys(object);
  return actual.length === keys.length && keys.every((key) => Object.hasOwn(object, key));
}

/** Accepts a JSON string (DB column / backup) or an object; null when it is not a valid scope. */
export function parseTemplateScope(value: unknown): TemplateScope | null {
  let candidate = value;
  if (typeof candidate === 'string') {
    try {
      candidate = JSON.parse(candidate);
    } catch {
      return null;
    }
  }
  if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) return null;
  const object = candidate as Record<string, unknown>;

  if (object.type === 'set') {
    if (!hasExactKeys(object, ['type', 'setId', 'mode'])) return null;
    if (!isId(object.setId)) return null;
    if (object.mode !== 'complete' && object.mode !== 'master') return null;
    return { type: 'set', setId: object.setId, mode: object.mode };
  }
  if (object.type === 'pokedex') {
    if (!hasExactKeys(object, ['type', 'from', 'to'])) return null;
    if (!isDexNumber(object.from) || !isDexNumber(object.to) || object.from > object.to) {
      return null;
    }
    return { type: 'pokedex', from: object.from, to: object.to };
  }
  if (object.type === 'artist') {
    if (!hasExactKeys(object, ['type', 'artist'])) return null;
    // isShownText allows '', but an artist scope with no artist matches nothing.
    if (!isShownText(object.artist, MAX_ARTIST_LENGTH) || object.artist.length === 0) return null;
    return { type: 'artist', artist: object.artist };
  }
  return null;
}

function generationSuffix(from: number, to: number): string {
  const first = GENERATIONS.find((entry) => entry.from === from);
  const last = GENERATIONS.find((entry) => entry.to === to);
  if (!first || !last || first.gen > last.gen) return '';
  return first.gen === last.gen ? ` (Gen ${first.gen})` : ` (Gens ${first.gen}–${last.gen})`;
}

export function scopeLabel(scope: TemplateScope, setName?: string): string {
  switch (scope.type) {
    case 'set':
      return `${setName ?? scope.setId} · ${scope.mode === 'master' ? 'Master set' : 'Complete set'}`;
    case 'pokedex':
      return `Pokédex #${scope.from}–#${scope.to}${generationSuffix(scope.from, scope.to)}`;
    case 'artist':
      return `Artist: ${scope.artist}`;
  }
}
