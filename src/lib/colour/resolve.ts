/**
 * Decides a card's colour group from its metadata, its stored artwork reading
 * and any per-card colour fix (spec 7.3, rules 1-6). Pure: no React or DB imports.
 */
import type { ColourGroupKey } from '../binder/groupKeys';

export interface ColourCardMeta {
  name: string;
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
  'mega hyper rare',
  'secret rare',
  'full art trainer',
  'shiny ultra rare',
]);
// Frame cards share one frame colour, so the energy type is enough.
const FRAME_RARITIES = new Set(['common', 'uncommon', 'rare', 'holo rare', 'rare holo']);

function energyGroup(types: string[]): ColourGroupKey {
  return types.length > 0 ? (ENERGY_COLOUR[types[0]] ?? 'white') : 'white';
}

// About 280 basic Energy printings have no types, only a name like "Fire Energy".
const BASIC_ENERGY_NAME =
  /^(?:Basic )?(Grass|Fire|Water|Lightning|Psychic|Fighting|Darkness|Metal|Fairy|Dragon|Colorless) Energy$/i;

function basicEnergyTypeFromName(name: string): string | null {
  const match = BASIC_ENERGY_NAME.exec(name.trim());
  if (!match) return null;
  const typed = match[1];
  return typed.charAt(0).toUpperCase() + typed.slice(1).toLowerCase();
}

export function resolveColourGroup(
  meta: ColourCardMeta,
  reading: StoredReading | null,
  override: ColourGroupKey | null,
): ResolvedGroup {
  if (override) return override;
  // Trimmed like rarity.ts, so a stray space never changes a card's colour rule.
  const rarity = (meta.rarity ?? '').trim().toLowerCase();

  if (meta.supertype === 'Trainer' && !FULL_ART_RARITIES.has(rarity)) return 'trainer';
  if (meta.supertype === 'Energy') {
    if (meta.types.length > 0) return energyGroup(meta.types);
    const named = basicEnergyTypeFromName(meta.name);
    return named ? energyGroup([named]) : 'trainer';
  }
  if (FRAME_RARITIES.has(rarity)) return energyGroup(meta.types);
  if (rarity === 'hyper rare' || rarity === 'mega hyper rare') return 'gold';

  if (!meta.hasImage) return 'no-image';
  if (reading === null) return 'pending';
  if (reading.status === 'no-image') return 'no-image';
  return reading.artGroup ?? energyGroup(meta.types);
}
