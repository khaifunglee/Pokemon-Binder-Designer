import { ScrollView, StyleSheet, Text, View } from 'react-native';

import type { TourPageCopy } from '../../lib/onboarding/tourPages';
import { TourVisualView } from './visuals';

/** One tour page. The text area scrolls so long copy still fits a small phone. */
export function TourPageView({
  page,
  width,
  active,
}: {
  page: TourPageCopy;
  width: number;
  active: boolean;
}) {
  const contentWidth = width - 48;
  return (
    <View style={[styles.page, { width }]}>
      {/* Decorative mock-ups of other screens: hidden so a screen reader reads the title and body. */}
      <View
        style={styles.visual}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <TourVisualView visual={page.visual} icon={page.icon} width={contentWidth} active={active} />
      </View>
      <ScrollView
        style={styles.textArea}
        contentContainerStyle={styles.textContent}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.title}>{page.title}</Text>
        <Text style={styles.body}>{page.body}</Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, paddingHorizontal: 24, paddingTop: 12 },
  visual: { minHeight: 150, alignItems: 'center', justifyContent: 'center', paddingVertical: 8 },
  textArea: { flex: 1 },
  textContent: { gap: 10, paddingVertical: 12 },
  title: { fontSize: 22, fontWeight: '700', textAlign: 'center', color: '#111' },
  body: { fontSize: 15, lineHeight: 22, textAlign: 'center', color: '#333' },
});
