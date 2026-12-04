import { asc, eq, inArray } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { useMemo } from 'react';

import { db } from '../../db/client';
import { appSettings, binders, cards, collection, pages, slots } from '../../db/schema';
import type { BinderRow, SlotRow } from '../../db/schema';
import { pocketBadges } from '../../lib/binder/badges';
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
 * Owned variants in the card's own `variants` order, then unknown/manual ones
 * alphabetically, so badges keep a stable position between renders.
 */
function orderOwnedVariants(
  owned: ReadonlySet<string> | undefined,
  cardVariants: readonly string[],
): string[] {
  if (!owned) return [];
  const known = cardVariants.filter((variant) => owned.has(variant));
  const extra = [...owned].filter((variant) => !cardVariants.includes(variant)).sort();
  return [...known, ...extra];
}

/** Live view of a binder's pages and pockets; re-renders on any DB change. */
export function useBinderSpread(binderId: string): {
  binder: BinderRow | null;
  pages: PageVM[];
} {
  const { data: binderRows } = useLiveQuery(
    db.select().from(binders).where(eq(binders.id, binderId)),
    [binderId],
  );

  const { data: slotRows } = useLiveQuery(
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
    [binderId],
  );

  // Owned variants of the cards placed in this binder, read live so that
  // checklist changes update the "+" badges without touching the slots.
  const { data: ownedRows } = useLiveQuery(
    db
      .selectDistinct({ cardId: collection.cardId, variant: collection.variant })
      .from(collection)
      .innerJoin(slots, eq(slots.cardId, collection.cardId))
      .innerJoin(pages, eq(slots.pageId, pages.id))
      .where(eq(pages.binderId, binderId)),
    [binderId],
  );

  const { data: badgeSettingRows } = useLiveQuery(
    db.select().from(appSettings).where(inArray(appSettings.key, [SHOW_VARIANT_BADGES_KEY])),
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
        badges:
          showBadges && row.slot.cardId !== null
            ? pocketBadges({
                placedVariant: row.slot.variant,
                baseVariant: row.cardVariants?.[0] ?? null,
                ownedVariants: orderOwnedVariants(
                  ownedByCard.get(row.slot.cardId),
                  row.cardVariants ?? [],
                ),
                stacking,
              })
            : [],
      });
    }
    return [...byPage.values()].sort((a, b) => a.pageIndex - b.pageIndex);
  }, [slotRows, ownedRows, showBadges, stacking]);

  return { binder: binderRows?.[0] ?? null, pages: pageVMs };
}
