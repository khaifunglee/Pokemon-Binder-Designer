import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { pocketBadges } from '../../../lib/binder/badges';
import { CardFace } from '../../cards/CardFace';
import { variantLabel } from '../../cards/variantLabels';
import { tourCardImageUri } from './tourCardImages';
import { CARD_ASPECT } from '../../binders/PageGrid';

const POCKET_WIDTH = 60;
const POCKET_HEIGHT = POCKET_WIDTH / CARD_ASPECT;
const GAP = 24;
// Each pocket travels half the distance between the two, so they meet in the middle.
const TRAVEL = (POCKET_WIDTH + GAP) / 2;
// Base Set Pikachu (base1-58) as TCGdex lists it: a normal print and a 1st Edition print.
const BASE_VARIANT = 'normal';
const OTHER_VARIANT = '1stEditionNormal';
const PIKACHU_IMAGE = tourCardImageUri('base1-58');
// The real pocket badge for a stacked pocket: the base print gets none, the other variant "+Label".
const BADGE_TEXT = pocketBadges({
  placedVariant: BASE_VARIANT,
  baseVariant: BASE_VARIANT,
  ownedVariants: [BASE_VARIANT, OTHER_VARIANT],
  stacking: true,
}).join(' ');

/**
 * Two variant pockets slide into one pocket with a badge, hold, then reset (about 3s).
 * Runs on the UI thread; reduced motion shows the merged end frame.
 */
export function StackVariantsVisual({ active }: { active: boolean }) {
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(reducedMotion ? 1 : 0);

  useEffect(() => {
    if (reducedMotion) {
      progress.value = 1;
      return;
    }
    // The pager keeps off-screen pages mounted, so loop only while this page is the visible one.
    cancelAnimation(progress);
    progress.value = 0;
    if (!active) return;
    progress.value = withRepeat(
      withSequence(
        withTiming(0, { duration: 700 }),
        withTiming(1, { duration: 800 }),
        withTiming(1, { duration: 1100 }),
        withTiming(0, { duration: 0 }),
      ),
      -1,
    );
    return () => cancelAnimation(progress);
  }, [reducedMotion, active, progress]);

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
          <CardFace name="Pikachu" number="58" imageUri={PIKACHU_IMAGE} style={styles.face} />
        </Animated.View>
        <Animated.View style={[styles.pocket, styles.right, rightStyle]}>
          <CardFace name="Pikachu" number="58" imageUri={PIKACHU_IMAGE} style={styles.face} />
        </Animated.View>
        <Animated.View style={[styles.badge, badgeStyle]} pointerEvents="none">
          <Text style={styles.badgeText}>{BADGE_TEXT}</Text>
        </Animated.View>
      </View>
      <Animated.View style={[styles.labels, labelsStyle]}>
        <Text style={styles.label}>{variantLabel(BASE_VARIANT)}</Text>
        <Text style={styles.label}>{variantLabel(OTHER_VARIANT)}</Text>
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
