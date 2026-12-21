import type { SortStrategy } from '../../db/schema';
import type { ResolvedGroup } from '../colour/resolve';
import { isFullArt, rarityBucket, rarityRank } from './rarity';

/**
 * Sort comparators for auto-organize. Pure: callers join slot contents
 * with card/set metadata into SortableEntry and get back the new order.
 * sort_strategy is logic only — never conflate with visual_theme.
 */

export interface SortableEntry {
  slotId: string;
  cardId: string;
  cardName: string;
  /** Collector number, e.g. "25", "025a", "TG12". */
  number: string;
  setId: string;
  setReleaseDate: string; // "YYYY/MM/DD" sorts lexicographically
  types: string[];
  nationalPokedexNumbers: number[];
  rarity: string | null;
  supertype: string;
  /**
   * Resolved colour reading; the DB layer fills it, and only the
   * 'colour-gradient' sort needs it. Missing = not read yet ('pending').
   */
  colour?: { group: ResolvedGroup; hue: number | null; lightness: number | null };
}

/** Canonical TCG energy-type order for the colour strategy. */
const TYPE_ORDER = [
  'Grass',
  'Fire',
  'Water',
  'Lightning',
  'Psychic',
  'Fighting',
  'Darkness',
  'Metal',
  'Fairy',
  'Dragon',
  'Colorless',
] as const;

/** "025a" → [25, "A"]; "TG12" → [Infinity+lex "TG", 12] handled via parts. */
function numberParts(raw: string): { prefix: string; num: number; suffix: string } {
  const m = raw.trim().toUpperCase().match(/^([A-Z]*)(\d*)(.*)$/);
  const prefix = m?.[1] ?? '';
  const num = m?.[2] ? parseInt(m[2], 10) : Number.POSITIVE_INFINITY;
  const suffix = m?.[3] ?? '';
  return { prefix, num, suffix };
}

export function compareCollectorNumbers(a: string, b: string): number {
  const pa = numberParts(a);
  const pb = numberParts(b);
  // Un-prefixed numbers ("25") come before prefixed ranges ("TG12", "GG01").
  if (pa.prefix !== pb.prefix) return pa.prefix < pb.prefix ? -1 : 1;
  if (pa.num !== pb.num) return pa.num - pb.num;
  return pa.suffix < pb.suffix ? -1 : pa.suffix > pb.suffix ? 1 : 0;
}

/**
 * Release date, then set id, then collector number — the master-set order.
 * Sets with no release date ('' when TCGdex omits it) go after every dated
 * set (user decision 2026-11-23), not first as a plain string compare would.
 */
export function compareMasterSet(a: SortableEntry, b: SortableEntry): number {
  if (a.setReleaseDate !== b.setReleaseDate) {
    if (a.setReleaseDate === '') return 1;
    if (b.setReleaseDate === '') return -1;
    return a.setReleaseDate < b.setReleaseDate ? -1 : 1;
  }
  if (a.setId !== b.setId) return a.setId < b.setId ? -1 : 1;
  return compareCollectorNumbers(a.number, b.number);
}

/** Colour grouping key: energy-type index; Trainers then Energy last. */
export function typeRank(e: SortableEntry): number {
  if (e.supertype !== 'Pokémon') {
    // Trainers then Energy after all Pokémon.
    return e.supertype === 'Trainer' ? TYPE_ORDER.length + 1 : TYPE_ORDER.length + 2;
  }
  const idx = TYPE_ORDER.indexOf(e.types[0] as (typeof TYPE_ORDER)[number]);
  return idx === -1 ? TYPE_ORDER.length : idx;
}

/** The ENERGY_GROUP_KEYS key for an entry, or 'other' (Pokémon with no known type). */
export function energyGroupKey(e: SortableEntry): string {
  if (e.supertype === 'Trainer') return 'trainer';
  if (e.supertype !== 'Pokémon') return 'energy';
  const type = e.types[0];
  return TYPE_ORDER.some((known) => known === type) ? type.toLowerCase() : 'other';
}

function compareEnergyType(a: SortableEntry, b: SortableEntry): number {
  const ra = typeRank(a);
  const rb = typeRank(b);
  if (ra !== rb) return ra - rb;
  if (a.cardName !== b.cardName) return a.cardName < b.cardName ? -1 : 1;
  return compareMasterSet(a, b);
}

export function dexRank(e: SortableEntry): number {
  return e.nationalPokedexNumbers.length
    ? Math.min(...e.nationalPokedexNumbers)
    : Number.POSITIVE_INFINITY; // trainers/energies after all Pokémon
}

// The ladder and bucket lookup live in rarity.ts; re-exported for organize.ts.
export { rarityBucket };

export const RARITY_BUCKET_COUNT = 8;

function comparePokedex(a: SortableEntry, b: SortableEntry): number {
  const ra = dexRank(a);
  const rb = dexRank(b);
  if (ra !== rb) return ra - rb;
  return compareMasterSet(a, b);
}

function compareRarity(a: SortableEntry, b: SortableEntry): number {
  const ra = rarityRank(a.rarity);
  const rb = rarityRank(b.rarity);
  if (ra !== rb) return ra - rb;
  return compareMasterSet(a, b);
}

/**
 * Inside one colour group: measured cards by shifted hue (red wraps, so +20
 * keeps pinkish reds beside reds), light to dark; achromatic cards (no hue)
 * after hued ones; unmeasured cards last. Ties fall back to master-set order.
 * Full-art cards (rarity buckets 3-6) come before framed ones, so the tiers are sorted apart.
 */
function compareColourGradient(a: SortableEntry, b: SortableEntry): number {
  // Full art first so the chase cards sit together; each tier keeps the order below.
  const fullArtA = isFullArt(a.rarity);
  if (fullArtA !== isFullArt(b.rarity)) return fullArtA ? -1 : 1;
  const ca = a.colour ?? { group: 'pending', hue: null, lightness: null };
  const cb = b.colour ?? { group: 'pending', hue: null, lightness: null };
  const tier = (c: typeof ca) => (c.hue !== null ? 0 : c.lightness !== null ? 1 : 2);
  if (tier(ca) !== tier(cb)) return tier(ca) - tier(cb);
  if (ca.hue !== null && cb.hue !== null) {
    const ha = (ca.hue + 20) % 360;
    const hb = (cb.hue + 20) % 360;
    if (ha !== hb) return ha - hb;
  }
  if (ca.lightness !== null && cb.lightness !== null && ca.lightness !== cb.lightness) {
    return cb.lightness - ca.lightness;
  }
  return compareMasterSet(a, b);
}

/**
 * The new order of entries for a strategy; 'custom' returns the input
 * order untouched (custom means "wherever the user put things").
 */
export function sortEntries(
  entries: SortableEntry[],
  strategy: SortStrategy,
): SortableEntry[] {
  const copy = [...entries];
  switch (strategy) {
    case 'custom':
      return copy;
    case 'master-set':
      return copy.sort(compareMasterSet);
    case 'colour-gradient':
      return copy.sort(compareColourGradient);
    case 'energy-type':
      return copy.sort(compareEnergyType);
    case 'pokedex':
      return copy.sort(comparePokedex);
    case 'rarity':
      return copy.sort(compareRarity);
  }
}
