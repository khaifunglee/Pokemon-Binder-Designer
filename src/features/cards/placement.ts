import { and, asc, eq, ne } from 'drizzle-orm';
import { Alert } from 'react-native';

import { getBoolSettingSync } from '../../db/appSettings';
import { assertCollectionBinder } from '../../db/binderGuards';
import type { Db } from '../../db/client';
import { markOwnedSync } from '../../db/collectionService';
import { binders, pages, slots } from '../../db/schema';
import type { CardRow } from '../../db/schema';
import { resolvePlacement } from '../../lib/binder/stacking';
import type { PlacementResolution } from '../../lib/binder/stacking';
import { errorSummary } from '../../lib/errorSummary';
import { PLACE_MARKS_OWNED_KEY } from '../../lib/settings';
import { useUiStore } from '../../state/uiStore';

/**
 * Put a card in a pocket — the given variant, or its default (first) one.
 * With stacking on, another variant of a card already in the binder joins
 * that pocket instead. `neverStack` is for mirror capture, which must record
 * the physical pocket as it is. Errors are logged and reported here, so
 * callers can fire and forget; the result says whether the card was placed.
 */
export function placeIntoSlot(
  db: Db,
  binderId: string,
  slotId: string,
  card: CardRow,
  variant?: string,
  options?: { neverStack?: boolean },
): boolean {
  const chosenVariant = variant ?? card.variants[0] ?? 'normal';
  let resolution: PlacementResolution;
  try {
    // One synchronous transaction: the reads and writes can't interleave with another write.
    resolution = db.transaction((tx) => {
      const [binder] = tx
        .select({ kind: binders.kind, variantStacking: binders.variantStacking })
        .from(binders)
        .where(eq(binders.id, binderId))
        .all();
      if (!binder) throw new Error('binder not found');
      // Template pockets come from their scope; placing (or mirror capture) would break that.
      assertCollectionBinder(binder);

      const binderPockets = tx
        .select({ slotId: slots.id, cardId: slots.cardId, variant: slots.variant })
        .from(slots)
        .innerJoin(pages, eq(slots.pageId, pages.id))
        .where(eq(pages.binderId, binderId))
        .orderBy(asc(pages.pageIndex), asc(slots.slotIndex))
        .all();

      const elsewhere = tx
        .select({ id: slots.id })
        .from(slots)
        .innerJoin(pages, eq(slots.pageId, pages.id))
        .innerJoin(binders, eq(pages.binderId, binders.id))
        .where(
          and(
            eq(slots.cardId, card.id),
            eq(slots.variant, chosenVariant),
            ne(slots.id, slotId),
            // A template pocket is a view over the collection, not a physical copy.
            eq(binders.kind, 'collection'),
          ),
        )
        .limit(1)
        .all();

      const result = resolvePlacement({
        stacking: binder.variantStacking && !options?.neverStack,
        placeMarksOwned: getBoolSettingSync(tx, PLACE_MARKS_OWNED_KEY),
        targetSlotId: slotId,
        cardId: card.id,
        variant: chosenVariant,
        binderPockets,
        printPlacedElsewhere: elsewhere.length > 0,
      });

      if (result.action === 'stack') {
        // Marked owned whatever the setting: the user explicitly added this variant to the pocket.
        markOwnedSync(tx, [{ cardId: card.id, variant: chosenVariant, spares: false }]);
      } else {
        tx.update(slots)
          .set({ cardId: card.id, variant: chosenVariant, condition: null })
          .where(eq(slots.id, result.slotId))
          .run();
        if (result.markOwned) {
          markOwnedSync(tx, [
            { cardId: card.id, variant: chosenVariant, spares: result.markSpares },
          ]);
        }
      }
      tx.update(binders).set({ updatedAt: new Date() }).where(eq(binders.id, binderId)).run();
      return result;
    });
  } catch (e) {
    console.warn('[placement] place failed', errorSummary(e));
    Alert.alert('Card not placed', 'Something went wrong. Your binder was not changed.');
    return false;
  }
  // Flash only after the commit, so a rolled-back write never looks placed.
  useUiStore.getState().notePlacement(resolution.slotId);
  return true;
}
