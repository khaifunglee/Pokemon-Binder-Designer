import { inArray } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { db } from '../../db/client';
import { appSettings, cards, collection } from '../../db/schema';
import {
  getTemplateState,
  loadBinderCatalogue,
  syncTemplatePockets,
  type ScopeCatalogue,
  type TemplateState,
} from '../../db/templateService';
import { useWatchedQuery } from '../../db/useWatchedQuery';
import { variantBadgeLabel } from '../../lib/binder/badges';
import { layoutSpec } from '../../lib/binder/layout';
import { SHOW_VARIANT_BADGES_KEY, parseBoolSetting } from '../../lib/settings';
import { ownedLookupFrom } from '../../lib/template/ownership';
import type { PocketKey } from '../../lib/template/pockets';
import { templatePocketView, visiblePageIndexes } from '../../lib/template/pocketView';
import type { GridPocket } from '../binders/PageGrid';
import { showFailure } from './showFailure';

export interface TemplatePocketVM extends GridPocket {
  key: PocketKey;
  /** The pocket's own card's variants (empty until loaded, or for dex/none pockets). */
  cardVariants: string[];
  template: NonNullable<GridPocket['template']>;
}

export interface TemplatePageVM {
  pageId: string;
  pageIndex: number;
  /** Empty for pages away from the current one: only the visible spread is built. */
  pockets: TemplatePocketVM[];
}

interface CardInfo {
  name: string;
  number: string;
  imageSmallUri: string | null;
  imageLargeUri: string | null;
  variants: string[];
}

/**
 * A template binder's pages. Structure (pockets, out-of-scope, dex shown cards, pending) comes
 * from `getTemplateState`, reloaded on `reload()`. Card pockets read ownership live from
 * `collection`, so a toggle shows at once without reloading the state.
 */
export function useTemplateSpread(binderId: string, currentPage: number) {
  const [state, setState] = useState<TemplateState | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [cardInfo, setCardInfo] = useState<ReadonlyMap<string, CardInfo>>(new Map());

  const reload = useCallback(async (): Promise<TemplateState | null> => {
    // One catalogue load serves both sync and state: an artist scope scans ~20k cards.
    let catalogue: ScopeCatalogue | undefined;
    try {
      catalogue = await loadBinderCatalogue(db, binderId);
      await syncTemplatePockets(db, binderId, catalogue);
    } catch (e) {
      // The binder still opens with the pockets it already has.
      showFailure('sync failed', 'Could not add new pockets', e, 'Something went wrong. Please try again.');
    }
    try {
      const next = await getTemplateState(db, binderId, catalogue);
      setState(next);
      setLoadFailed(false);
      return next;
    } catch (e) {
      showFailure('state load failed', 'Could not open this binder', e, 'Something went wrong. Please try again.');
      setLoadFailed(true);
      return null;
    }
  }, [binderId]);

  // useWatchedQuery: an import or restore writes `collection` row by row while this is mounted.
  const ownedRows = useWatchedQuery(
    db.select({ cardId: collection.cardId, variant: collection.variant }).from(collection),
    [collection],
    [],
  );
  const owned = useMemo(() => ownedLookupFrom(ownedRows), [ownedRows]);

  const { data: badgeSettingRows } = useLiveQuery(
    db.select().from(appSettings).where(inArray(appSettings.key, [SHOW_VARIANT_BADGES_KEY])),
  );
  const showBadges = parseBoolSetting(badgeSettingRows?.[0]?.value ?? null);

  const slotsPerPage = state ? layoutSpec(state.binder.layout).slotsPerPage : 1;
  const pageCount = state ? Math.ceil(state.pockets.length / slotsPerPage) : 0;
  const visiblePages = useMemo(
    () => visiblePageIndexes(currentPage, pageCount),
    [currentPage, pageCount],
  );

  const visibleViews = useMemo(() => {
    if (!state) return [];
    const context = {
      owned,
      dexShownCardId: state.shownCardId,
      outOfScope: state.outOfScope,
      speciesNameByDex: state.speciesNameByDex,
    };
    return visiblePages.map((pageIndex) => {
      const pockets = state.pockets.slice(pageIndex * slotsPerPage, (pageIndex + 1) * slotsPerPage);
      return { pageIndex, pockets: pockets.map((p) => ({ pocket: p, view: templatePocketView(p, context) })) };
    });
  }, [state, owned, visiblePages, slotsPerPage]);

  // Card details only for the visible spread: an artist binder can hold ~1,800 pockets.
  const missingIds = useMemo(() => {
    const ids = new Set<string>();
    for (const page of visibleViews) {
      for (const { pocket, view } of page.pockets) {
        if (view.imageCardId !== null) ids.add(view.imageCardId);
        if (pocket.key.kind === 'card') ids.add(pocket.key.cardId);
      }
    }
    return [...ids].filter((id) => !cardInfo.has(id)).sort();
  }, [visibleViews, cardInfo]);
  const missingKey = missingIds.join(',');

  useEffect(() => {
    if (missingIds.length === 0) return;
    let cancelled = false;
    db.select({
      id: cards.id,
      name: cards.name,
      number: cards.number,
      imageSmallUri: cards.imageSmallUri,
      imageLargeUri: cards.imageLargeUri,
      variants: cards.variants,
    })
      .from(cards)
      // Three pages of at most 16 pockets: well under SQLite's bound-parameter limit.
      .where(inArray(cards.id, missingIds))
      .then((rows) => {
        if (cancelled) return;
        setCardInfo((previous) => {
          const next = new Map(previous);
          for (const { id, ...info } of rows) next.set(id, info);
          return next;
        });
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        showFailure('card load failed', 'Could not load these cards', e, 'Something went wrong. Please try again.');
      });
    return () => {
      cancelled = true;
    };
    // missingKey stands in for missingIds, which is a new array every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missingKey]);

  const pages = useMemo((): TemplatePageVM[] => {
    if (!state) return [];
    const built = new Map<number, TemplatePocketVM[]>();
    for (const page of visibleViews) {
      built.set(
        page.pageIndex,
        page.pockets.map(({ pocket, view }) => {
          const image = view.imageCardId !== null ? cardInfo.get(view.imageCardId) : undefined;
          const own = pocket.key.kind === 'card' ? cardInfo.get(pocket.key.cardId) : undefined;
          return {
            slot: { id: pocket.slotId, cardId: view.imageCardId, variant: view.variant },
            key: pocket.key,
            cardVariants: own?.variants ?? [],
            imageSmallUri: image?.imageSmallUri ?? null,
            imageLargeUri: image?.imageLargeUri ?? null,
            cardName: image?.name ?? null,
            cardNumber: image?.number ?? null,
            badges: showBadges && view.variant !== null ? [variantBadgeLabel(view.variant)] : [],
            template: {
              filled: view.filled,
              outOfScope: view.outOfScope,
              placeholderText: view.placeholderText,
            },
          };
        }),
      );
    }
    return Array.from({ length: pageCount }, (_, pageIndex) => ({
      pageId: `${binderId}:${pageIndex}`,
      pageIndex,
      pockets: built.get(pageIndex) ?? [],
    }));
  }, [state, visibleViews, cardInfo, showBadges, pageCount, binderId]);

  return { state, pages, loadFailed, reload, cardInfo, owned };
}
