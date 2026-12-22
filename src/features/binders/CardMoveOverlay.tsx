import { useCallback, useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import type { SharedValue } from 'react-native-reanimated';

import { pocketOrigin } from '../../lib/binder/dnd';
import type { GridGeometry } from '../../lib/binder/dnd';
import type { AppliedMove } from '../../lib/binder/pageMoves';
import type { OwnedLookup } from '../../lib/template/ownership';
import { CardFace } from '../cards/CardFace';
import { GreyscaleCardFace } from '../template/GreyscaleCardFace';

export type { AppliedMove } from '../../lib/binder/pageMoves';

const DURATION_MS = 450;
/** Extra lift on a sliding card at the middle of its path. */
const SLIDE_LIFT = 0.06;

interface Props {
  /** From pageMoves: at most two per pocket on the page, so the sprite count is fixed by page size. */
  moves: AppliedMove[];
  /** Grid position relative to the overlay's parent, which the overlay fills. */
  geometry: GridGeometry;
  imageFor(cardId: string): string | null;
  /** Templates only: cards not owned move in black and white, as their pockets show them. */
  owned?: OwnedLookup;
  onDone(): void;
  /** While false every card holds its old pocket, e.g. during the screen transition. */
  playing?: boolean;
}

interface SpriteProps {
  move: AppliedMove;
  geometry: GridGeometry;
  progress: SharedValue<number>;
  imageUri: string | null;
  missing: boolean;
}

function MoveSprite({ move, geometry, progress, imageUri, missing }: SpriteProps) {
  const Face = missing ? GreyscaleCardFace : CardFace;
  const from = move.from === null ? null : pocketOrigin(geometry, move.from);
  const to = move.to === null ? null : pocketOrigin(geometry, move.to);
  // A leaving card heads for the nearer side edge of the page, one pocket's width.
  const leaveDirection = move.from !== null && move.from % geometry.cols < (geometry.cols - 1) / 2 ? -1 : 1;
  const leaveDistance = leaveDirection * (geometry.pocketWidth + geometry.gap);

  const style = useAnimatedStyle(() => {
    const p = progress.value;
    if (from !== null && to !== null) {
      return {
        opacity: 1,
        transform: [
          { translateX: from.x + (to.x - from.x) * p },
          { translateY: from.y + (to.y - from.y) * p },
          { scale: 1 + SLIDE_LIFT * Math.sin(Math.PI * p) },
        ],
      };
    }
    if (from !== null) {
      return {
        opacity: 1 - p,
        transform: [{ translateX: from.x + leaveDistance * p }, { translateY: from.y }, { scale: 1 }],
      };
    }
    if (to !== null) {
      return {
        opacity: p,
        transform: [{ translateX: to.x }, { translateY: to.y }, { scale: 0.92 + 0.08 * p }],
      };
    }
    return { opacity: 0 };
  });

  return (
    <Animated.View
      style={[styles.sprite, { width: geometry.pocketWidth, height: geometry.pocketHeight }, style]}
    >
      {/* The sprite only knows the image: a nameless placeholder tile reads better for
          450 ms than "Unknown card" on a card the pocket names a moment later. */}
      <Face name="" number={null} imageUri={imageUri} style={styles.face} contentFit="cover" />
    </Animated.View>
  );
}

function spriteKey(move: AppliedMove): string {
  return `${move.from ?? 'in'}:${move.to ?? 'out'}`;
}

/**
 * The Apply animation on one page: in-page moves slide from the old pocket to the new one,
 * leaving cards slide out and fade, arriving cards fade in. One shared progress value drives
 * every sprite on the UI thread, so a busy JS thread can't stall it, and onDone fires once.
 */
export function CardMoveOverlay({ moves, geometry, imageFor, owned, onDone, playing = true }: Props) {
  const progress = useSharedValue(0);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const finish = useCallback(() => onDoneRef.current(), []);

  useEffect(() => {
    if (!playing) return;
    // A cancelled timing must still release the pager and the hidden pockets, so onDone
    // fires whether or not it finished. The JS timer covers a callback that never comes;
    // the parent's finish is idempotent, so both firing is harmless.
    const fallback = setTimeout(finish, DURATION_MS + 300);
    progress.value = withTiming(1, { duration: DURATION_MS, easing: Easing.out(Easing.cubic) }, () => {
      runOnJS(finish)();
    });
    return () => clearTimeout(fallback);
  }, [playing, progress, finish]);

  // Sliding cards render last so they pass over the ones fading in or out.
  const ordered = [
    ...moves.filter((m) => m.to === null),
    ...moves.filter((m) => m.from === null),
    ...moves.filter((m) => m.from !== null && m.to !== null),
  ];

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {ordered.map((move) => (
        <MoveSprite
          key={spriteKey(move)}
          move={move}
          geometry={geometry}
          progress={progress}
          imageUri={imageFor(move.cardId)}
          missing={owned !== undefined && !owned.owns(move.cardId, move.variant)}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  sprite: {
    position: 'absolute',
    top: 0,
    left: 0,
    borderRadius: 6,
    overflow: 'hidden',
    backgroundColor: '#fff',
  },
  face: { width: '100%', height: '100%' },
});
