import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { CardFace } from '../../cards/CardFace';
import { CARD_ASPECT } from '../../binders/PageGrid';

const POCKET_WIDTH = 60;
const POCKET_HEIGHT = POCKET_WIDTH / CARD_ASPECT;
const GAP = 24;
// Each pocket travels half the distance between the two, so they meet in the middle.
const TRAVEL = (POCKET_WIDTH + GAP) / 2;

/**
 * Two variant pockets slide into one pocket with a badge, hold, then reset (about 3s).
 * Runs on the UI thread; reduced motion shows the merged end frame.
 */
export function StackVariantsVisual() {
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(reducedMotion ? 1 : 0);

  useEffect(() => {
    if (reducedMotion) {
      progress.value = 1;
      return;
    }
    progress.value = withRepeat(
      withSequence(
        withTiming(0, { duration: 700 }),
        withTiming(1, { duration: 800 }),
        withTiming(1, { duration: 1100 }),
        withTiming(0, { duration: 0 }),
      ),
      -1,
    );
  }, [reducedMotion, progress]);

  const leftStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: progress.value * TRAVEL }],
  }));
  const rightStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -progress.value * TRAVEL }],
  }));
  const badgeStyle = useAnimatedStyle(() => ({ opacity: progress.value }));
  const labelsStyle = useAnimatedStyle(() => ({ opacity: 1 - progress.value }));

  return (
    <View style={styles.wrap}>
      <View style={styles.stage}>
        <Animated.View style={[styles.pocket, styles.left, leftStyle]}>
          <CardFace name="Pikachu" number="58" imageUri={null} style={styles.face} />
        </Animated.View>
        <Animated.View style={[styles.pocket, styles.right, rightStyle]}>
          <CardFace name="Pikachu" number="58" imageUri={null} style={styles.face} />
        </Animated.View>
        <Animated.View style={[styles.badge, badgeStyle]} pointerEvents="none">
          <Text style={styles.badgeText}>2 variants</Text>
        </Animated.View>
      </View>
      <Animated.View style={[styles.labels, labelsStyle]}>
        <Text style={styles.label}>Unlimited</Text>
        <Text style={styles.label}>Unlimited Holo</Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 8 },
  stage: {
    width: POCKET_WIDTH * 2 + GAP,
    height: POCKET_HEIGHT,
  },
  pocket: {
    position: 'absolute',
    top: 0,
    width: POCKET_WIDTH,
    height: POCKET_HEIGHT,
    borderRadius: 4,
    overflow: 'hidden',
  },
  left: { left: 0 },
  right: { right: 0 },
  face: { width: POCKET_WIDTH, height: POCKET_HEIGHT },
  badge: {
    position: 'absolute',
    bottom: 4,
    alignSelf: 'center',
    left: (POCKET_WIDTH * 2 + GAP) / 2 - 38,
    width: 76,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: '#e3350d',
    alignItems: 'center',
  },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  labels: { flexDirection: 'row', gap: 16 },
  label: { fontSize: 11, color: '#546e7a' },
});
