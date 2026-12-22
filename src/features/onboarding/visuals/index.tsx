import { StyleSheet, Text } from 'react-native';

import type { TourVisual } from '../../../lib/onboarding/tourPages';
import { AddCardVisual } from './AddCardVisual';
import { BinderKindsVisual } from './BinderKindsVisual';
import { ChecklistVisual } from './ChecklistVisual';
import { ColourGroupsVisual } from './ColourGroupsVisual';
import { MoveListVisual } from './MoveListVisual';
import { PageToolsVisual } from './PageToolsVisual';
import { StackVariantsVisual } from './StackVariantsVisual';
import { StatsVisual } from './StatsVisual';

/** Large page icon: the visual for concept pages. */
function IconVisual({ icon }: { icon: string }) {
  return <Text style={styles.icon}>{icon}</Text>;
}

/** `width` is the content width a visual must fit. */
export function TourVisualView({
  visual,
  icon,
  width,
  active,
}: {
  visual: TourVisual;
  icon: string;
  width: number;
  /** True only while this page is the one on screen; drives the looping animations. */
  active: boolean;
}) {
  switch (visual) {
    case 'binderKinds':
      return <BinderKindsVisual width={width} />;
    case 'checklist':
      return <ChecklistVisual width={width} />;
    case 'addCard':
      return <AddCardVisual width={width} />;
    case 'stackVariants':
      return <StackVariantsVisual active={active} />;
    case 'pageTools':
      return <PageToolsVisual width={width} />;
    case 'colourGroups':
      return <ColourGroupsVisual active={active} />;
    case 'stats':
      return <StatsVisual width={width} />;
    case 'moveList':
      return <MoveListVisual width={width} />;
    case 'none':
      return <IconVisual icon={icon} />;
  }
}

const styles = StyleSheet.create({
  icon: { fontSize: 72, textAlign: 'center' },
});
