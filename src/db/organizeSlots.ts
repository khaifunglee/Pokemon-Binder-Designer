import { asc, eq } from 'drizzle-orm';

import { COLOUR_GROUP_KEYS, GROUPED_STRATEGIES } from '../lib/binder/groupKeys';
import type { ColourGroupKey, GroupedStrategy } from '../lib/binder/groupKeys';
import type { OrganizePlan, OrganizeSlot, PocketContents } from '../lib/binder/organize';
import { resolveColourGroup } from '../lib/colour/resolve';
import type { StoredReading } from '../lib/colour/resolve';
import type { Tx } from './appendPages';
import type { Db } from './client';
import { binders, cardColours, cards, pages, sets, slots } from './schema';
import type { BinderRow, SortStrategy } from './schema';

/**
 * Reading a binder's pockets with their sort metadata, shared by the collection organize
 * path (organize.ts) and the flexible template one (templateOrganize.ts).
 */

export type ApplyResult = { status: 'applied'; changed: number } | { status: 'stale' };

/** A plan plus the pockets it was built from (the move list needs their card names). */
export interface PreparedOrganizePlan {
  plan: OrganizePlan;
  organizeSlots: OrganizeSlot[];
  /** sleeved[i]: pocket i holds a physical card. Null for collection binders, where every filled pocket does. */
  sleeved: boolean[] | null;
}

export type OrganizeStrategy = Exclude<SortStrategy, 'custom'>;

export function isGroupedStrategy(strategy: OrganizeStrategy): strategy is GroupedStrategy {
  return GROUPED_STRATEGIES.some((grouped) => grouped === strategy);
}

// colour_override and art_group are plain text columns; an unknown key would match no
// group in buildSequence and the card would silently fall out of the sequence.
export function asColourGroupKey(value: string | null): ColourGroupKey | null {
  return COLOUR_GROUP_KEYS.find((key) => key === value) ?? null;
}

export function readBinderSync(tx: Tx | Db, binderId: string): BinderRow {
  const [binder] = tx.select().from(binders).where(eq(binders.id, binderId)).all();
  if (!binder) throw new Error(`binder ${binderId} not found`);
  return binder;
}

export function toContents(row: {
  cardId: string | null;
  variant: string | null;
  condition: string | null;
}): PocketContents | null {
  return row.cardId === null
    ? null
    : { cardId: row.cardId, variant: row.variant, condition: row.condition };
}

/** Pockets with the sort metadata of their card, including its resolved colour. */
export function loadOrganizeSlotsSync(tx: Tx | Db, binderId: string): OrganizeSlot[] {
  const rows = tx
    .select({
      slotId: slots.id,
      cardId: slots.cardId,
      variant: slots.variant,
      condition: slots.condition,
      cardName: cards.name,
      number: cards.number,
      setId: cards.setId,
      types: cards.types,
      nationalPokedexNumbers: cards.nationalPokedexNumbers,
      rarity: cards.rarity,
      supertype: cards.supertype,
      imageSmallUri: cards.imageSmallUri,
      colourOverride: cards.colourOverride,
      setReleaseDate: sets.releaseDate,
      readingStatus: cardColours.status,
      artGroup: cardColours.artGroup,
      hue: cardColours.hue,
      lightness: cardColours.lightness,
    })
    .from(slots)
    .innerJoin(pages, eq(slots.pageId, pages.id))
    .leftJoin(cards, eq(slots.cardId, cards.id))
    .leftJoin(sets, eq(cards.setId, sets.id))
    .leftJoin(cardColours, eq(cardColours.cardId, cards.id))
    .where(eq(pages.binderId, binderId))
    .orderBy(asc(pages.pageIndex), asc(slots.slotIndex))
    .all();

  return rows.map((r) => {
    if (r.cardId === null) return { slotId: r.slotId, contents: null, sortable: null };
    const types = r.types ?? [];
    const supertype = r.supertype ?? '';
    // A stale reading (old algorithm or image) still sorts; the colour queue refreshes it.
    const reading: StoredReading | null =
      r.readingStatus === null
        ? null
        : r.readingStatus === 'no-image'
          ? { status: 'no-image' }
          : {
              status: 'measured',
              artGroup: asColourGroupKey(r.artGroup),
              hue: r.hue,
              // resolveColourGroup never reads lightness; the sort below gets the stored value.
              lightness: r.lightness ?? 0,
            };
    const measured = reading?.status === 'measured';
    const group = resolveColourGroup(
      { name: r.cardName ?? '', supertype, rarity: r.rarity, types, hasImage: r.imageSmallUri != null },
      reading,
      asColourGroupKey(r.colourOverride),
    );
    return {
      slotId: r.slotId,
      contents: toContents(r),
      sortable: {
        cardId: r.cardId,
        cardName: r.cardName ?? '',
        number: r.number ?? '',
        setId: r.setId ?? '',
        setReleaseDate: r.setReleaseDate ?? '',
        types,
        nationalPokedexNumbers: r.nationalPokedexNumbers ?? [],
        rarity: r.rarity,
        supertype,
        colour: {
          group,
          hue: measured ? r.hue : null,
          lightness: measured ? r.lightness : null,
        },
      },
    };
  });
}
