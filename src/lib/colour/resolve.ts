/**
 * Decides a card's colour group from its metadata, its stored artwork reading
 * and any per-card colour fix (spec 7.3, rules 1-6). Pure: no React or DB imports.
 */
import type { ColourGroupKey } from '../binder/groupKeys';

export interface ColourCardMeta {
  supertype: string;
  rarity: string | null;
  types: string[];
  hasImage: boolean;
}

export type StoredReading =
  | { status: 'measured'; artGroup: ColourGroupKey | null; hue: number | null; lightness: number }
  | { status: 'no-image' };

export type ResolvedGroup = ColourGroupKey | 'no-image' | 'pending';

/** The user's energy type to colour table (spec 7.2). */
export const ENERGY_COLOUR: Record<string, ColourGroupKey> = {
  Grass: 'green',
  Fire: 'red',
  Water: 'blue',
  Lightning: 'yellow',
  Psychic: 'purple',
  Fighting: 'brown',
  Darkness: 'black',
  Metal: 'grey',
  Fairy: 'pink',
  Dragon: 'gold',
  Colorless: 'white',
};

// A Trainer with one of these rarities is full art, so it is read from its artwork.
const FULL_ART_RARITIES = new Set([
  'ultra rare',
  'illustration rare',
  'special illustration rare',
  'hyper rare',
  'secret rare',
  'full art trainer',
  'shiny ultra rare',
]);
// Frame cards share one frame colour, so the energy type is enough.
const FRAME_RARITIES = new Set(['common', 'uncommon', 'rare', 'holo rare', 'rare holo']);

function energyGroup(types: string[]): ColourGroupKey {
  return types.length > 0 ? (ENERGY_COLOUR[types[0]] ?? 'white') : 'white';
}

export function resolveColourGroup(
  meta: ColourCardMeta,
  reading: StoredReading | null,
  override: ColourGroupKey | null,
): ResolvedGroup {
  if (override) return override;
  const rarity = (meta.rarity ?? '').toLowerCase();

  if (meta.supertype === 'Trainer' && !FULL_ART_RARITIES.has(rarity)) return 'trainer';
  if (meta.supertype === 'Energy') return meta.types.length > 0 ? energyGroup(meta.types) : 'trainer';
  if (FRAME_RARITIES.has(rarity)) return energyGroup(meta.types);
  if (rarity === 'hyper rare') return 'gold';

  if (!meta.hasImage) return 'no-image';
  if (reading === null) return 'pending';
  if (reading.status === 'no-image') return 'no-image';
  return reading.artGroup ?? energyGroup(meta.types);
}
