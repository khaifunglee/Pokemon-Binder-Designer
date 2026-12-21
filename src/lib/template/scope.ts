import { isId, isShownText } from '../backup/fieldRules';
import { KNOWN_VARIANTS } from '../tcgdex/mappers';

/** A card the user added to a flexible template by hand; variant is only set for Pokémon master. */
export interface TemplateExtra {
  cardId: string;
  variant: string | null;
}

export type TemplateScope =
  | { type: 'set'; setId: string; mode: 'complete' | 'master' }
  | { type: 'pokedex'; from: number; to: number }
  | { type: 'artist'; artist: string; extras: TemplateExtra[] }
  | { type: 'pokemon'; dex: number; mode: 'complete' | 'master'; extras: TemplateExtra[] };

export type FlexibleScope = Extract<TemplateScope, { type: 'artist' | 'pokemon' }>;

export const MAX_TEMPLATE_EXTRAS = 500;

export function isFlexibleScope(scope: TemplateScope | null): scope is FlexibleScope {
  return scope !== null && (scope.type === 'artist' || scope.type === 'pokemon');
}

/** Only a Pokémon master set has one pocket per variant, so only there do extras carry a variant. */
export function extrasUseVariants(scope: FlexibleScope): boolean {
  return scope.type === 'pokemon' && scope.mode === 'master';
}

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

function parseExtras(value: unknown, variantsAllowed: boolean): TemplateExtra[] | null {
  if (!Array.isArray(value) || value.length > MAX_TEMPLATE_EXTRAS) return null;
  const seen = new Set<string>();
  const extras: TemplateExtra[] = [];
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return null;
    const object = entry as Record<string, unknown>;
    if (!hasExactKeys(object, ['cardId', 'variant'])) return null;
    if (!isId(object.cardId)) return null;
    const variant = object.variant;
    if (variantsAllowed) {
      // null is a card with no variants: a master set gives it one variant-less pocket.
      if (variant !== null) {
        if (typeof variant !== 'string') return null;
        if (!(KNOWN_VARIANTS as readonly string[]).includes(variant)) return null;
      }
    } else if (variant !== null) {
      return null;
    }
    // JSON.stringify keeps the pair unambiguous even if an id contains the separator.
    const key = JSON.stringify([object.cardId, variant]);
    if (seen.has(key)) return null;
    seen.add(key);
    extras.push({ cardId: object.cardId, variant: variant as string | null });
  }
  return extras;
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
    const hasExtras = Object.hasOwn(object, 'extras');
    if (!hasExactKeys(object, hasExtras ? ['type', 'artist', 'extras'] : ['type', 'artist'])) {
      return null;
    }
    // isShownText allows '', but an artist scope with no artist matches nothing.
    if (!isShownText(object.artist, MAX_ARTIST_LENGTH) || object.artist.length === 0) return null;
    const extras = hasExtras ? parseExtras(object.extras, false) : [];
    if (!extras) return null;
    return { type: 'artist', artist: object.artist, extras };
  }
  if (object.type === 'pokemon') {
    const hasExtras = Object.hasOwn(object, 'extras');
    if (!hasExactKeys(object, hasExtras ? ['type', 'dex', 'mode', 'extras'] : ['type', 'dex', 'mode'])) {
      return null;
    }
    if (!isDexNumber(object.dex)) return null;
    if (object.mode !== 'complete' && object.mode !== 'master') return null;
    const extras = hasExtras ? parseExtras(object.extras, object.mode === 'master') : [];
    if (!extras) return null;
    return { type: 'pokemon', dex: object.dex, mode: object.mode, extras };
  }
  return null;
}

function generationSuffix(from: number, to: number): string {
  const first = GENERATIONS.find((entry) => entry.from === from);
  const last = GENERATIONS.find((entry) => entry.to === to);
  if (!first || !last || first.gen > last.gen) return '';
  return first.gen === last.gen ? ` (Gen ${first.gen})` : ` (Gens ${first.gen}–${last.gen})`;
}

export function scopeLabel(scope: TemplateScope, displayName?: string): string {
  switch (scope.type) {
    case 'set':
      return `${displayName ?? scope.setId} · ${scope.mode === 'master' ? 'Master set' : 'Complete set'}`;
    case 'pokedex':
      return `Pokédex #${scope.from}–#${scope.to}${generationSuffix(scope.from, scope.to)}`;
    case 'artist':
      return `Artist: ${scope.artist}`;
    case 'pokemon':
      return `${displayName ?? `#${scope.dex}`} · ${scope.mode === 'master' ? 'Master set' : 'Complete'}`;
  }
}
