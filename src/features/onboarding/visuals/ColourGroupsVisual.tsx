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
  type SharedValue,
} from 'react-native-reanimated';

/** Static chips in GroupChipStrip's style. The real strip needs gesture-handler, which is absent on first launch. */
const GROUPS = [
  { name: 'Red', colour: '#ef5350' },
  { name: 'Blue', colour: '#42a5f5' },
  { name: 'Green', colour: '#66bb6a' },
] as const;

// Blocks as they start (mixed up); `group` is the index in GROUPS, which is also the sorted order.
const START_ORDER = [2, 0, 1, 2, 1, 0] as const;
const BLOCK_WIDTH = 28;
const BLOCK_GAP = 6;
const STEP = BLOCK_WIDTH + BLOCK_GAP;

/** Where each block ends up: a stable sort of START_ORDER by group. */
const END_INDEX: number[] = START_ORDER.map((group, startIndex) => {
  let before = 0;
  START_ORDER.forEach((other, otherIndex) => {
    if (other < group || (other === group && otherIndex < startIndex)) before += 1;
  });
  return before;
});

function Block({ startIndex, progress }: { startIndex: number; progress: SharedValue<number> }) {
  const shift = (END_INDEX[startIndex] - startIndex) * STEP;
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: shift * progress.value }] }));
  return (
    <Animated.View
      style={[styles.block, { backgroundColor: GROUPS[START_ORDER[startIndex]].colour }, style]}
    />
  );
}

/**
 * Coloured blocks settle into colour groups on a ~3s loop, UI thread. Reduced motion shows the
 * sorted end frame.
 */
export function ColourGroupsVisual({ active }: { active: boolean }) {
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
        withTiming(1, { duration: 900 }),
        withTiming(1, { duration: 1200 }),
        withTiming(0, { duration: 0 }),
      ),
      -1,
    );
    return () => cancelAnimation(progress);
  }, [reducedMotion, active, progress]);

  return (
    <View style={styles.wrap}>
      <View style={styles.chips}>
        {GROUPS.map((group) => (
          <View key={group.name} style={styles.chip}>
            <Text style={styles.chipText}>{group.name}</Text>
          </View>
        ))}
      </View>
      <View style={styles.blocks}>
        {START_ORDER.map((_, i) => (
          // The list is fixed and never reorders, so the index is a stable key.
          <Block key={i} startIndex={i} progress={progress} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 14 },
  chips: { flexDirection: 'row', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#cfd8dc',
    backgroundColor: '#fff',
  },
  chipText: { fontSize: 13, color: '#37474f', fontWeight: '600' },
  blocks: { flexDirection: 'row', gap: BLOCK_GAP, height: 40 },
  block: { width: BLOCK_WIDTH, height: 40, borderRadius: 4 },
});
