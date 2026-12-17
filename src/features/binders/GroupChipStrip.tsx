import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions } from 'react-native';
import type { AccessibilityActionEvent, LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  scrollTo,
  useAnimatedRef,
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useScrollOffset,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';

import { chipDropIndex, edgeDirection, moveItem } from '../../lib/binder/dnd';
import { GROUP_LABELS } from '../../lib/binder/groupKeys';

// Same long-press as dragging a card in a binder.
const LONG_PRESS_MS = 350;
const CHIP_GAP = 8;
const EDGE_WIDTH = 40;
/** Auto-scroll speed while a dragged chip rests near the strip's edge (~13 chips overflow it). */
const AUTO_SCROLL_PX_PER_FRAME = 6;
const SHIFT_MS = 150;

interface Props {
  /** Draggable group keys in their current order (tail keys are not passed in). */
  keys: string[];
  /** Called once per drop that changes the order. */
  onReorder(keys: string[]): void;
}

/** UI-thread drag state shared by every chip. */
interface DragValues {
  /** Strip position of the dragged chip; -1 = no drag. */
  dragIndex: SharedValue<number>;
  /** Where the dragged chip would land if dropped now. */
  dropIndex: SharedValue<number>;
  /** How far the dragged chip has moved in content coordinates (finger plus auto-scroll). */
  offset: SharedValue<number>;
  widths: SharedValue<number[]>;
}

interface ChipProps {
  label: string;
  index: number;
  count: number;
  dragging: boolean;
  drag: DragValues;
  gesture: ReturnType<typeof Gesture.Pan>;
  onLayout(event: LayoutChangeEvent): void;
  onMoveBy(step: -1 | 1): void;
}

function Chip({ label, index, count, dragging, drag, gesture, onLayout, onMoveBy }: ChipProps) {
  const style = useAnimatedStyle(() => {
    const dragged = drag.dragIndex.value;
    // No drag: straight back to 0, so the new order renders without a slide from old offsets.
    if (dragged < 0) return { transform: [{ translateX: 0 }, { scale: 1 }] };
    if (dragged === index) return { transform: [{ translateX: drag.offset.value }, { scale: 1.08 }] };
    // Chips between the dragged chip's old and new place step aside by its width.
    const drop = drag.dropIndex.value;
    const room = (drag.widths.value[dragged] ?? 0) + CHIP_GAP;
    let shift = 0;
    if (dragged < index && index <= drop) shift = -room;
    else if (drop <= index && index < dragged) shift = room;
    return { transform: [{ translateX: withTiming(shift, { duration: SHIFT_MS }) }, { scale: 1 }] };
  });

  const onAccessibilityAction = (event: AccessibilityActionEvent) => {
    if (event.nativeEvent.actionName === 'decrement' && index > 0) onMoveBy(-1);
    if (event.nativeEvent.actionName === 'increment' && index < count - 1) onMoveBy(1);
  };

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        onLayout={onLayout}
        style={[styles.chip, dragging && styles.chipDragging, style]}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`${label}, group ${index + 1} of ${count}`}
        accessibilityHint="Long-press and drag to reorder"
        accessibilityActions={[
          { name: 'decrement', label: 'Move earlier' },
          { name: 'increment', label: 'Move later' },
        ]}
        onAccessibilityAction={onAccessibilityAction}
      >
        <Text style={styles.chipText}>{label}</Text>
      </Animated.View>
    </GestureDetector>
  );
}

/**
 * Group order chips for a grouped sort. Long-press a chip and drag it sideways; the others
 * make room and the strip auto-scrolls at its edges. Drop commits the new order.
 * Gesture and movement run on the UI thread (gesture-handler + Reanimated), like card drags.
 */
export function GroupChipStrip({ keys, onReorder }: Props) {
  const { width: windowWidth } = useWindowDimensions();
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const scrollX = useScrollOffset(scrollRef);
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const draggingRef = useRef<string | null>(null);
  const keysRef = useRef(keys);
  keysRef.current = keys;
  /** Measured chip layouts in content coordinates, by key. */
  const layoutsRef = useRef(new Map<string, { x: number; width: number }>());

  const dragIndex = useSharedValue(-1);
  const translation = useSharedValue(0);
  const scrollAtStart = useSharedValue(0);
  const edgeDir = useSharedValue(0);
  const lefts = useSharedValue<number[]>([]);
  const widths = useSharedValue<number[]>([]);
  const contentWidth = useSharedValue(0);
  const viewportWidth = useSharedValue(0);
  const offset = useDerivedValue(() => translation.value + scrollX.value - scrollAtStart.value);
  const dropIndex = useDerivedValue(() =>
    chipDropIndex(lefts.value, widths.value, dragIndex.value, offset.value),
  );
  const drag: DragValues = { dragIndex, dropIndex, offset, widths };

  const syncLayouts = useCallback(() => {
    const measured = keysRef.current.map((key) => layoutsRef.current.get(key) ?? { x: 0, width: 0 });
    lefts.value = measured.map((m) => m.x);
    widths.value = measured.map((m) => m.width);
  }, [lefts, widths]);

  const resetDrag = useCallback(() => {
    dragIndex.value = -1;
    translation.value = 0;
    edgeDir.value = 0;
  }, [dragIndex, translation, edgeDir]);

  // After a drop the chips are reset only once the new order has rendered, so they don't
  // flash back to the old order for a frame. Keyed on the order's content, not the array,
  // so a parent re-render mid-drag can't cancel the drag.
  const order = keys.join('\n');
  useLayoutEffect(() => {
    syncLayouts();
    resetDrag();
  }, [order, syncLayouts, resetDrag]);

  const beginDrag = useCallback((key: string) => {
    draggingRef.current = key;
    setDraggingKey(key);
  }, []);

  const endDrag = useCallback(
    (from: number, to: number) => {
      if (draggingRef.current === null) return;
      draggingRef.current = null;
      setDraggingKey(null);
      if (from >= 0 && to >= 0 && from !== to) {
        onReorder(moveItem(keysRef.current, from, to));
        return;
      }
      resetDrag();
    },
    [onReorder, resetDrag],
  );

  const cancelDrag = useCallback(() => {
    if (draggingRef.current === null) return;
    draggingRef.current = null;
    setDraggingKey(null);
    resetDrag();
  }, [resetDrag]);

  const autoScroll = useFrameCallback(() => {
    if (dragIndex.value < 0 || edgeDir.value === 0) return;
    const maxScroll = Math.max(0, contentWidth.value - viewportWidth.value);
    const next = Math.min(maxScroll, Math.max(0, scrollX.value + edgeDir.value * AUTO_SCROLL_PX_PER_FRAME));
    if (next !== scrollX.value) scrollTo(scrollRef, next, 0, false);
  }, false);
  const autoScrollActive = draggingKey !== null;
  useEffect(() => {
    autoScroll.setActive(autoScrollActive);
  }, [autoScroll, autoScrollActive]);

  const chipGesture = (index: number, key: string) =>
    Gesture.Pan()
      .activateAfterLongPress(LONG_PRESS_MS)
      .onStart(() => {
        scrollAtStart.value = scrollX.value;
        translation.value = 0;
        edgeDir.value = 0;
        dragIndex.value = index;
        runOnJS(beginDrag)(key);
      })
      .onUpdate((e) => {
        translation.value = e.translationX;
        edgeDir.value = edgeDirection(e.absoluteX, windowWidth, EDGE_WIDTH);
      })
      // A cancelled gesture (e.g. the system takes the touch) must not commit a reorder;
      // onFinalize resets the drag state either way.
      .onEnd((_event, success) => {
        if (success) runOnJS(endDrag)(dragIndex.value, dropIndex.value);
      })
      .onFinalize(() => {
        runOnJS(cancelDrag)();
      });

  return (
    <Animated.ScrollView
      ref={scrollRef}
      horizontal
      // A drag owns the finger; the strip moves only by auto-scroll meanwhile.
      scrollEnabled={draggingKey === null}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.content}
      onLayout={(e) => {
        viewportWidth.value = e.nativeEvent.layout.width;
      }}
      onContentSizeChange={(width) => {
        contentWidth.value = width;
      }}
    >
      {keys.map((key, index) => (
        <Chip
          key={key}
          label={GROUP_LABELS[key] ?? key}
          index={index}
          count={keys.length}
          dragging={draggingKey === key}
          drag={drag}
          gesture={chipGesture(index, key)}
          onLayout={(e) => {
            const { x, width } = e.nativeEvent.layout;
            layoutsRef.current.set(key, { x, width });
            syncLayouts();
          }}
          onMoveBy={(step) => onReorder(moveItem(keys, index, index + step))}
        />
      ))}
    </Animated.ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { flexDirection: 'row', gap: CHIP_GAP, paddingHorizontal: 12, paddingVertical: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#cfd8dc',
    backgroundColor: '#fff',
  },
  // Drawn above its neighbours while it travels over them.
  chipDragging: {
    zIndex: 10,
    elevation: 4,
    borderColor: '#e3350d',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  chipText: { fontSize: 13, color: '#37474f', fontWeight: '600' },
});
