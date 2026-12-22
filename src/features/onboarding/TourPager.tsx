import { useCallback, useRef, useState, type ReactNode } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { TOUR_PAGES } from '../../lib/onboarding/tourPages';
import { TourPageView } from './TourPageView';

const LAST_INDEX = TOUR_PAGES.length - 1;

function TourPagerContent({ onClose, footer }: { onClose: () => void; footer?: ReactNode }) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const listRef = useRef<FlatList>(null);
  const [index, setIndex] = useState(0);
  // Rapid taps can outrun the state update, so the clamp reads the ref.
  const indexRef = useRef(0);
  const closedRef = useRef(false);

  const close = useCallback(() => {
    if (closedRef.current) return;
    closedRef.current = true;
    onClose();
  }, [onClose]);

  const goTo = useCallback((next: number) => {
    const clamped = Math.max(0, Math.min(LAST_INDEX, next));
    indexRef.current = clamped;
    setIndex(clamped);
    listRef.current?.scrollToIndex({ index: clamped, animated: true });
  }, []);

  const onMomentumEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const settled = Math.round(event.nativeEvent.contentOffset.x / width);
    const clamped = Math.max(0, Math.min(LAST_INDEX, settled));
    indexRef.current = clamped;
    setIndex(clamped);
  };

  const isLast = index === LAST_INDEX;

  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <Text style={styles.counter}>
        Step {index + 1} of {TOUR_PAGES.length}
      </Text>
      <FlatList
        ref={listRef}
        data={TOUR_PAGES}
        keyExtractor={(page) => page.key}
        renderItem={({ item, index: itemIndex }) => (
          <TourPageView page={item} width={width} active={itemIndex === index} />
        )}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onMomentumEnd}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        style={styles.list}
      />
      <View style={styles.dots}>
        {TOUR_PAGES.map((page, i) => (
          <View key={page.key} style={[styles.dot, i === index && styles.dotOn]} />
        ))}
      </View>
      <View style={styles.buttons}>
        {isLast ? (
          <View style={styles.skipSpacer} />
        ) : (
          <Pressable onPress={close} style={styles.skip} accessibilityRole="button">
            <Text style={styles.skipText}>Skip</Text>
          </Pressable>
        )}
        <Pressable
          onPress={isLast ? close : () => goTo(indexRef.current + 1)}
          style={styles.next}
          accessibilityRole="button"
        >
          <Text style={styles.nextText}>{isLast ? 'Done' : 'Next'}</Text>
        </Pressable>
      </View>
      {footer}
    </View>
  );
}

/**
 * The swipe-through tour. Renders outside NavigationContainer and GestureHandlerRootView on
 * first launch, so it uses only plain RN touch handling and brings its own SafeAreaProvider.
 */
export function TourPager(props: { onClose: () => void; footer?: ReactNode }) {
  return (
    <SafeAreaProvider>
      <TourPagerContent {...props} />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  counter: { textAlign: 'center', color: '#999', fontSize: 13, paddingTop: 12 },
  list: { flex: 1 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, paddingVertical: 10 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#d5d9dc' },
  dotOn: { backgroundColor: '#e3350d' },
  buttons: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingBottom: 12,
  },
  skip: { paddingHorizontal: 20, paddingVertical: 10 },
  skipSpacer: { width: 60 },
  skipText: { color: '#e3350d', fontWeight: '600', fontSize: 15 },
  next: {
    backgroundColor: '#e3350d',
    paddingHorizontal: 28,
    paddingVertical: 12,
    borderRadius: 8,
  },
  nextText: { color: '#fff', fontWeight: '600', fontSize: 15 },
});
