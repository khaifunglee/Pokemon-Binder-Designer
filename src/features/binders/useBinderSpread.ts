import { asc, eq, inArray } from 'drizzle-orm';
import { useMemo } from 'react';

import { db } from '../../db/client';
import { appSettings, binders, cards, collection, pages, slots } from '../../db/schema';
import type { BinderRow, SlotRow } from '../../db/schema';
import { useWatchedQuery } from '../../db/useWatchedQuery';
import { binderBadges } from '../../lib/binder/badges';
import { SHOW_VARIANT_BADGES_KEY, parseBoolSetting } from '../../lib/settings';

export interface PocketVM {
  slot: SlotRow;
  imageSmallUri: string | null;
  imageLargeUri: string | null;
  cardName: string | null;
  cardNumber: string | null;
  /** Variant chips for the pocket corner; empty when badges are switched off. */
  badges: string[];
}

export interface PageVM {
  pageId: string;
  pageIndex: number;
  pockets: PocketVM[];
}

/**
 * Live view of a binder's pages and pockets. Uses useWatchedQuery, not useLiveQuery: a
 * re-sort rewrites thousands of pockets (one change event each), and moving a page only
 * changes `pages`.
 */
export function useBinderSpread(binderId: string): {
  binder: BinderRow | null;
  pages: PageVM[];
} {
  const binderRows = useWatchedQuery(
    db.select().from(binders).where(eq(binders.id, binderId)),
    [binders],
    [binderId],
  );

  const slotRows = useWatchedQuery(
    db
      .select({
        slot: slots,
        pageId: pages.id,
        pageIndex: pages.pageIndex,
        imageSmallUri: cards.imageSmallUri,
        imageLargeUri: cards.imageLargeUri,
        cardName: cards.name,
        cardNumber: cards.number,
        cardVariants: cards.variants,
      })
      .from(slots)
      .innerJoin(pages, eq(slots.pageId, pages.id))
      .leftJoin(cards, eq(slots.cardId, cards.id))
      .where(eq(pages.binderId, binderId))
      .orderBy(asc(pages.pageIndex), asc(slots.slotIndex)),
    [slots, pages],
    [binderId],
  );

  // Query `collection` alone, filtered by the placed card ids, and re-subscribe when
  // that set changes (re-running the slots join on every ownership change would be
  // wasted work).
  const placedCardIds = useMemo(() => {
    const ids = new Set<string>();
    for (const row of slotRows ?? []) {
      if (row.slot.cardId !== null) ids.add(row.slot.cardId);
    }
    return [...ids].sort();
  }, [slotRows]);
  const placedCardKey = placedCardIds.join(',');

  const ownedRows = useWatchedQuery(
    db
      .select({ cardId: collection.cardId, variant: collection.variant })
      .from(collection)
      // An empty IN list matches nothing, so no special case is needed.
      .where(inArray(collection.cardId, placedCardIds)),
    [collection],
    [placedCardKey],
  );

  const badgeSettingRows = useWatchedQuery(
    db.select().from(appSettings).where(inArray(appSettings.key, [SHOW_VARIANT_BADGES_KEY])),
    [appSettings],
    [],
  );
  const showBadges = parseBoolSetting(badgeSettingRows?.[0]?.value ?? null);
  const stacking = binderRows?.[0]?.variantStacking ?? false;

  const pageVMs = useMemo(() => {
    const ownedByCard = new Map<string, Set<string>>();
    for (const row of ownedRows ?? []) {
      const set = ownedByCard.get(row.cardId) ?? new Set<string>();
      set.add(row.variant);
      ownedByCard.set(row.cardId, set);
    }

    // Only a card's stack pocket shows its other variants; extra copies don't.
    const badgesBySlot = showBadges
      ? binderBadges(
          (slotRows ?? []).map((row) => ({
            slotId: row.slot.id,
            cardId: row.slot.cardId,
            variant: row.slot.variant,
            cardVariants: row.cardVariants ?? [],
          })),
          ownedByCard,
          stacking,
        )
      : null;

    const byPage = new Map<string, PageVM>();
    for (const row of slotRows ?? []) {
      let page = byPage.get(row.pageId);
      if (!page) {
        page = { pageId: row.pageId, pageIndex: row.pageIndex, pockets: [] };
        byPage.set(row.pageId, page);
      }
      page.pockets.push({
        slot: row.slot,
        imageSmallUri: row.imageSmallUri,
        imageLargeUri: row.imageLargeUri,
        cardName: row.cardName,
        cardNumber: row.cardNumber,
        badges: badgesBySlot?.get(row.slot.id) ?? [],
      });
    }
    return [...byPage.values()].sort((a, b) => a.pageIndex - b.pageIndex);
  }, [slotRows, ownedRows, showBadges, stacking]);

  return { binder: binderRows?.[0] ?? null, pages: pageVMs };
}
