import { StyleSheet, Text } from 'react-native';

import type { TourVisual } from '../../../lib/onboarding/tourPages';

/** Large page icon: the visual for concept pages (and a stand-in until the mock-ups exist). */
function IconVisual({ icon }: { icon: string }) {
  return <Text style={styles.icon}>{icon}</Text>;
}

export function TourVisualView({
  visual: _visual,
  icon,
}: {
  visual: TourVisual;
  icon: string;
  width: number;
}) {
  return <IconVisual icon={icon} />;
}

const styles = StyleSheet.create({
  icon: { fontSize: 72, textAlign: 'center' },
});
