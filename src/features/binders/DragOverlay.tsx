import { useLayoutEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import type { HostInstance } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';

import { floatingCardOrigin } from '../../lib/binder/dnd';
import { CardFace } from '../cards/CardFace';

interface Props {
  imageUri: string | null;
  name: string | null;
  number: string | null;
  width: number;
  height: number;
  dragX: SharedValue<number>;
  dragY: SharedValue<number>;
  active: SharedValue<number>;
}

/**
 * The single floating card that follows the finger during a drag.
 * Position/scale run entirely on the UI thread via shared values.
 */
export function DragOverlay({ imageUri, name, number, width, height, dragX, dragY, active }: Props) {
  const layerRef = useRef<HostInstance>(null);
  /** The layer's window position; null until measured, and the card stays hidden until then. */
  const layerOrigin = useSharedValue<{ x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    layerRef.current?.measureInWindow((x, y) => {
      layerOrigin.set({ x, y });
    });
  }, [layerOrigin]);

  const style = useAnimatedStyle(() => {
    const origin = floatingCardOrigin(
      { x: dragX.value, y: dragY.value },
      layerOrigin.value ?? { x: 0, y: 0 },
      { width, height },
    );
    return {
      opacity: layerOrigin.value === null ? 0 : active.value,
      transform: [
        { translateX: origin.x },
        { translateY: origin.y },
        { scale: withSpring(active.value === 1 ? 1.08 : 0.9) },
      ],
    };
  });

  return (
    // Layout-only, so without collapsable={false} it could be flattened away and not measured.
    <View ref={layerRef} collapsable={false} pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Animated.View style={[styles.overlay, { width, height }, style]}>
        <CardFace
          name={name}
          number={number}
          imageUri={imageUri}
          style={styles.image}
          contentFit="cover"
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    borderRadius: 6,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 12,
  },
  image: { width: '100%', height: '100%', borderRadius: 6 },
});
