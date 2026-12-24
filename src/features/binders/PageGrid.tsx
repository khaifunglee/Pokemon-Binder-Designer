import { StyleSheet, Pressable, Text, View } from 'react-native';
import type { AccessibilityActionEvent } from 'react-native';
import Animated, { withSpring, withTiming } from 'react-native-reanimated';
import type { EntryAnimationsValues } from 'react-native-reanimated';

import type { BinderLayout } from '../../db/schema';
import { layoutSpec } from '../../lib/binder/layout';
import { pocketLabel } from '../../lib/binder/pocketLabel';
import { useUiStore } from '../../state/uiStore';
import { CardFace } from '../cards/CardFace';
import { GreyscaleCardFace } from '../template/GreyscaleCardFace';

export const CARD_ASPECT = 63 / 88; // physical card width/height

const NO_HIDDEN_SLOTS: ReadonlySet<string> = new Set();
const REMOVE_ACTIONS = [{ name: 'remove', label: 'Remove from this binder' }];

/** What the grid needs from a pocket; collection (PocketVM) and template pockets both fit. */
export interface GridPocket {
  /** `cardId` is the card whose face the pocket shows; null = empty pocket. */
  slot: { id: string; cardId: string | null; variant: string | null };
  imageSmallUri: string | null;
  imageLargeUri: string | null;
  cardName: string | null;
  cardNumber: string | null;
  badges: string[];
  /** Template pockets only: the face shows owned state instead of what was placed. */
  template?: {
    filled: boolean;
    outOfScope: boolean;
    placeholderText: string | null;
  };
}

interface Props<P extends GridPocket> {
  layout: BinderLayout;
  pockets: P[];
  pocketWidth: number;
  gap?: number;
  /**
   * Pockets that render empty while a floating copy of their card is on screen: the slot
   * being dragged, or the destination pockets while the Apply animation plays.
   */
  hiddenSlotIds?: ReadonlySet<string>;
  /** Slot awaiting a tap-to-place move target. */
  highlightSlotId?: string | null;
  onPocketPress?: (pocket: P) => void;
  onPocketLongPress?: (pocket: P) => void;
  /** Pockets a screen reader can remove, for screens where removing needs a long hold. */
  removableSlotIds?: ReadonlySet<string>;
  onRemovePocket?: (pocket: P) => void;
}

/** Card slides down into the pocket like entering a sleeve. */
function sleeveIn(values: EntryAnimationsValues) {
  'worklet';
  return {
    initialValues: {
      transform: [{ translateY: -values.targetHeight * 0.85 }],
    },
    animations: {
      transform: [
        { translateY: withSpring(0, { damping: 16, stiffness: 140, mass: 0.7 }) },
      ],
    },
  };
}

/** A gloss strip sweeping down as the card settles. */
function sheenIn(values: EntryAnimationsValues) {
  'worklet';
  return {
    initialValues: {
      opacity: 0.35,
      transform: [{ translateY: -values.targetHeight }],
    },
    animations: {
      opacity: withTiming(0, { duration: 520 }),
      transform: [{ translateY: withTiming(values.targetHeight, { duration: 520 }) }],
    },
  };
}

function Badges({ badges }: { badges: string[] }) {
  if (badges.length === 0) return null;
  return (
    <View style={styles.badgeColumn} pointerEvents="none">
      {badges.map((badge) => (
        <View key={badge} style={styles.badge}>
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      ))}
    </View>
  );
}

/** Owned in colour, missing in greyscale; never the collection binder's ＋. */
function TemplatePocketFace({
  pocket,
  template,
}: {
  pocket: GridPocket;
  template: NonNullable<GridPocket['template']>;
}) {
  const imageUri = pocket.imageSmallUri ?? pocket.imageLargeUri;
  let face = null;
  if (template.placeholderText !== null) {
    face = (
      <CardFace name={template.placeholderText} number={null} imageUri={null} style={styles.cardImage} />
    );
  } else if (pocket.slot.cardId !== null) {
    const Face = template.filled ? CardFace : GreyscaleCardFace;
    face = (
      <Face
        name={pocket.cardName}
        number={pocket.cardNumber}
        imageUri={imageUri}
        style={styles.cardImage}
        contentFit="cover"
        transition={100}
      />
    );
  }
  return (
    <>
      {face}
      <Badges badges={pocket.badges} />
      {template.outOfScope && (
        <View style={styles.outOfScopeTag} pointerEvents="none">
          <Text style={styles.outOfScopeText} numberOfLines={1}>
            Not in this binder
          </Text>
        </View>
      )}
    </>
  );
}

function PocketFace({
  pocket,
  hidden,
  justPlaced = false,
}: {
  pocket: GridPocket;
  hidden: boolean;
  justPlaced?: boolean;
}) {
  if (pocket.template) return <TemplatePocketFace pocket={pocket} template={pocket.template} />;
  if (pocket.slot.cardId !== null && !hidden) {
    const face = (
      <>
        <CardFace
          name={pocket.cardName}
          number={pocket.cardNumber}
          imageUri={pocket.imageSmallUri ?? pocket.imageLargeUri}
          style={styles.cardImage}
          contentFit="cover"
          transition={100}
        />
        <Badges badges={pocket.badges} />
      </>
    );
    if (!justPlaced) return face;
    // The pocket clips (overflow hidden), so the entering slide reads as
    // the card sliding into its sleeve, with a gloss sweep on top.
    return (
      <Animated.View
        key={`${pocket.slot.cardId}::${pocket.slot.variant}`}
        entering={sleeveIn}
        style={styles.sleeve}
      >
        {face}
        <Animated.View entering={sheenIn} style={styles.sheenWrap} pointerEvents="none">
          <View style={styles.sheen} />
        </Animated.View>
      </Animated.View>
    );
  }
  return <Text style={styles.plus}>＋</Text>;
}

export function PageGrid<P extends GridPocket>({
  layout,
  pockets,
  pocketWidth,
  gap = 6,
  hiddenSlotIds = NO_HIDDEN_SLOTS,
  highlightSlotId = null,
  onPocketPress,
  onPocketLongPress,
  removableSlotIds,
  onRemovePocket,
}: Props<P>) {
  const { rows, cols } = layoutSpec(layout);
  const pocketHeight = pocketWidth / CARD_ASPECT;

  const lastPlacedSlotId = useUiStore((s) => s.lastPlacedSlotId);
  const lastPlacedAt = useUiStore((s) => s.lastPlacedAt);
  const justPlaced = (slotId: string) =>
    slotId === lastPlacedSlotId && Date.now() - lastPlacedAt < 3000;

  return (
    <View style={[styles.page, { gap }]}>
      {Array.from({ length: rows }, (_, r) => (
        <View key={r} style={[styles.row, { gap }]}>
          {Array.from({ length: cols }, (_, c) => {
            const index = r * cols + c;
            const pocket = pockets[index];
            if (!pocket) return <View key={c} style={{ width: pocketWidth }} />;
            const hidden = hiddenSlotIds.has(pocket.slot.id);
            const filled =
              (pocket.slot.cardId != null || pocket.template?.placeholderText != null) && !hidden;
            return (
              <Pressable
                key={pocket.slot.id}
                onPress={() => onPocketPress?.(pocket)}
                onLongPress={() => onPocketLongPress?.(pocket)}
                accessibilityRole="button"
                accessibilityLabel={pocketLabel(pocket)}
                {...(removableSlotIds?.has(pocket.slot.id) && onRemovePocket
                  ? {
                      accessibilityActions: REMOVE_ACTIONS,
                      onAccessibilityAction: (event: AccessibilityActionEvent) => {
                        if (event.nativeEvent.actionName === 'remove') onRemovePocket(pocket);
                      },
                    }
                  : {})}
                style={[
                  styles.pocket,
                  { width: pocketWidth, height: pocketHeight },
                  !filled && styles.emptyPocket,
                  pocket.slot.id === highlightSlotId && styles.highlighted,
                ]}
              >
                <PocketFace
                  pocket={pocket}
                  hidden={hidden}
                  justPlaced={justPlaced(pocket.slot.id)}
                />
              </Pressable>
            );
          })}
        </View>
      ))}

    </View>
  );
}

const styles = StyleSheet.create({
  page: { alignItems: 'center', position: 'relative' },
  row: { flexDirection: 'row' },
  pocket: {
    borderRadius: 6,
    overflow: 'hidden',
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyPocket: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#bbb',
    backgroundColor: '#fafafa',
  },
  highlighted: { borderWidth: 2, borderStyle: 'solid', borderColor: '#e3350d' },
  cardImage: { width: '100%', height: '100%' },
  sleeve: { width: '100%', height: '100%' },
  sheenWrap: { ...StyleSheet.absoluteFill },
  sheen: {
    position: 'absolute',
    top: 0,
    left: '-20%',
    width: '140%',
    height: '35%',
    backgroundColor: '#fff',
    transform: [{ rotate: '-12deg' }],
  },
  plus: { fontSize: 22, color: '#bbb' },
  badgeColumn: { position: 'absolute', top: 4, right: 4, alignItems: 'flex-end', gap: 2 },
  badge: {
    backgroundColor: 'rgba(0,0,0,0.7)',
    borderRadius: 6,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  badgeText: { color: '#fff', fontSize: 9, fontWeight: '600' },
  outOfScopeTag: {
    position: 'absolute',
    left: 2,
    right: 2,
    bottom: 2,
    backgroundColor: 'rgba(255,248,225,0.92)',
    borderRadius: 4,
    paddingHorizontal: 3,
    paddingVertical: 1,
  },
  outOfScopeText: { color: '#8d6e63', fontSize: 8, fontWeight: '600', textAlign: 'center' },
});
