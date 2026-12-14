import type { ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';

import { CardFace } from '../cards/CardFace';

type Props = ComponentProps<typeof CardFace>;

/**
 * A card face in black and white, for a template pocket the user doesn't own.
 *
 * React Native 0.81's `filter` style can't do greyscale on iOS, so a grey layer with
 * `mixBlendMode: 'saturation'` takes the hue and brightness of the card below and drops its
 * saturation to zero. `isolation: 'isolate'` keeps the blend to this card rather than the
 * page behind it. Blend modes need the New Architecture (Expo SDK 54 has it on) and Android 10+.
 * The image still comes from expo-image, so its disk cache is used as for any other card.
 *
 * Kept self-contained so the fallback (a Skia Image with a greyscale ColorMatrix) is a swap of
 * this one file.
 */
export function GreyscaleCardFace({ style, ...faceProps }: Props) {
  return (
    <View style={[style, styles.isolate]}>
      <CardFace {...faceProps} style={StyleSheet.absoluteFill} />
      <View style={styles.desaturate} pointerEvents="none" />
    </View>
  );
}

const styles = StyleSheet.create({
  isolate: { isolation: 'isolate', overflow: 'hidden' },
  desaturate: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#808080',
    mixBlendMode: 'saturation',
  },
});
