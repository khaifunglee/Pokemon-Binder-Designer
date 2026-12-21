import { Image } from 'react-native';

/**
 * Card images bundled with the app (assets/tour-cards, see SOURCES.md) so the tour's mock-ups
 * show real cards offline, even before the catalogue has synced. Metro needs literal `require`
 * paths, hence the explicit list. `resolveAssetSource` turns each into a URI string, which is
 * what PageGrid, CardFace and ChecklistRow already take.
 */
const TOUR_CARD_SOURCES = {
  'me02.5-276': require('../../../../assets/tour-cards/me02.5-276-pikachu-ex.webp'),
  'me02-125': require('../../../../assets/tour-cards/me02-125-mega-charizard-x-ex.webp'),
  'sv06-188': require('../../../../assets/tour-cards/sv06-188-eevee.webp'),
  'me02.5-284': require('../../../../assets/tour-cards/me02.5-284-mega-gengar-ex.webp'),
  '30th-152': require('../../../../assets/tour-cards/30th-152-mew-ex.webp'),
  'sv03.5-166': require('../../../../assets/tour-cards/sv03.5-166-bulbasaur.webp'),
  'base1-1': require('../../../../assets/tour-cards/base1-1-alakazam.webp'),
  'base1-2': require('../../../../assets/tour-cards/base1-2-blastoise.webp'),
  'base1-3': require('../../../../assets/tour-cards/base1-3-chansey.webp'),
  'base1-4': require('../../../../assets/tour-cards/base1-4-charizard.webp'),
  'base1-5': require('../../../../assets/tour-cards/base1-5-clefairy.webp'),
  'base1-6': require('../../../../assets/tour-cards/base1-6-gyarados.webp'),
  'base1-7': require('../../../../assets/tour-cards/base1-7-hitmonchan.webp'),
  'base1-8': require('../../../../assets/tour-cards/base1-8-machamp.webp'),
  'base1-9': require('../../../../assets/tour-cards/base1-9-magneton.webp'),
  'base1-58': require('../../../../assets/tour-cards/base1-58-pikachu.webp'),
} as const;

export type TourCardId = keyof typeof TOUR_CARD_SOURCES;

/** URI string for a bundled tour card image. */
export function tourCardImageUri(cardId: TourCardId): string | null {
  return Image.resolveAssetSource(TOUR_CARD_SOURCES[cardId])?.uri ?? null;
}
