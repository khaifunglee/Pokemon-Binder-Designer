import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

import { readCardFacesSync } from '../../db/cards';
import { db } from '../../db/client';
import { errorSummary } from '../../lib/errorSummary';
import type { AppliedMoves, RootStackParamList } from '../../navigation/types';
import type { AppliedMove } from './CardMoveOverlay';

/** Starts the Apply animation if the back transition's end event never arrives. */
const CARD_MOVE_START_FALLBACK_MS = 700;

const NO_HIDDEN_SLOTS: ReadonlySet<string> = new Set();

/** The Apply animation on the page the user returned to from the preview. */
export interface CardMovePlayback {
  moves: AppliedMove[];
  images: Map<string, string | null>;
  /** Destination pockets: empty underneath until their card lands. */
  hiddenSlotIds: ReadonlySet<string>;
  /** False while the screen transition back from the preview is still running. */
  playing: boolean;
}

export interface CardMovePlaybackOptions {
  /** `route.params.appliedMoves`: consumed once, then cleared from the params. */
  appliedMoves: AppliedMoves | undefined;
  /** Only its length and which indexes exist are read. */
  pagesRef: RefObject<readonly unknown[]>;
  /** Shows a page at once, with no page turn (the pager's `jumpTo`). */
  jumpTo: (index: number) => void;
  navigation: NativeStackScreenProps<RootStackParamList, 'Binder'>['navigation'];
  /** The slot id of the pocket at `index` on page `page`, the id `PageGrid` hides by. */
  slotIdAt: (page: number, index: number) => string | undefined;
  /** The overlay is drawn only once the pager has a size; until then nothing is hidden. */
  pagerHeight: number;
}

export interface CardMovePlaybackState {
  /** Non-null from the moment the moves arrive until the animation finishes. */
  cardMove: CardMovePlayback | null;
  /** True when `<CardMoveOverlay>` should be drawn (`cardMove` set and the pager measured). */
  shown: boolean;
  /** Destination pockets to leave empty while shown; an empty set otherwise. */
  hiddenSlotIds: ReadonlySet<string>;
  imageFor: (cardId: string) => string | null;
  /** The overlay's `onDone`: ends playback and clears the route param. */
  finish: () => void;
}

/**
 * Plays an applied re-sort's card moves on the page the user returns to from the preview.
 * The moves are consumed once: the page is shown, each moving card held at its old pocket,
 * and the param cleared when the animation ends (or right away when there is nothing to play).
 */
export function useCardMovePlayback({
  appliedMoves,
  pagesRef,
  jumpTo,
  navigation,
  slotIdAt,
  pagerHeight,
}: CardMovePlaybackOptions): CardMovePlaybackState {
  const [cardMove, setCardMove] = useState<CardMovePlayback | null>(null);

  // A ref, not an effect dependency: a new resolver each render must not replay the moves.
  const slotIdAtRef = useRef(slotIdAt);
  slotIdAtRef.current = slotIdAt;

  useEffect(() => {
    if (!appliedMoves) return;
    const pageCount = pagesRef.current.length;
    if (pageCount > 0) {
      jumpTo(Math.max(0, Math.min(appliedMoves.page, pageCount - 1)));
    }

    const pageExists = pagesRef.current[appliedMoves.page] !== undefined;
    let playback: CardMovePlayback | null = null;
    if (pageExists && appliedMoves.moves.length > 0) {
      try {
        const faces = readCardFacesSync(db, appliedMoves.moves.map((move) => move.cardId));
        const images = new Map<string, string | null>();
        for (const [cardId, face] of faces) images.set(cardId, face.imageSmallUri);
        const hiddenSlotIds = new Set<string>();
        for (const move of appliedMoves.moves) {
          const slotId = move.to === null ? undefined : slotIdAtRef.current(appliedMoves.page, move.to);
          if (slotId !== undefined) hiddenSlotIds.add(slotId);
        }
        playback = { moves: appliedMoves.moves, images, hiddenSlotIds, playing: false };
      } catch (e) {
        // The sort is already saved; only the animation is skipped.
        console.warn('[organize] card-move animation skipped', errorSummary(e));
      }
    }
    if (playback) setCardMove(playback);
    else navigation.setParams({ appliedMoves: undefined });
  }, [appliedMoves, navigation, jumpTo, pagesRef]);

  // Play once the preview has slid away, so the move isn't hidden behind the transition.
  const cardMoveWaiting = cardMove !== null && !cardMove.playing;
  useEffect(() => {
    if (!cardMoveWaiting) return;
    const start = () => setCardMove((prev) => (prev && !prev.playing ? { ...prev, playing: true } : prev));
    const unsubscribe = navigation.addListener('transitionEnd', start);
    const fallback = setTimeout(start, CARD_MOVE_START_FALLBACK_MS);
    return () => {
      unsubscribe();
      clearTimeout(fallback);
    };
  }, [cardMoveWaiting, navigation]);

  const finish = useCallback(() => {
    setCardMove(null);
    navigation.setParams({ appliedMoves: undefined });
  }, [navigation]);

  const cardMoveImages = cardMove?.images;
  const imageFor = useCallback(
    (cardId: string) => cardMoveImages?.get(cardId) ?? null,
    [cardMoveImages],
  );

  const shown = cardMove !== null && pagerHeight > 0;
  const hiddenSlotIds = shown ? cardMove.hiddenSlotIds : NO_HIDDEN_SLOTS;

  return { cardMove, shown, hiddenSlotIds, imageFor, finish };
}
