import { and, eq, isNull, or, sql } from 'drizzle-orm';

import type { ColourGroupKey } from '../lib/binder/groupKeys';
import { ALGORITHM_VERSION } from '../lib/colour/classify';
import type { ArtReading } from '../lib/colour/classify';
import { resolveColourGroup } from '../lib/colour/resolve';
import type { ResolvedGroup, StoredReading } from '../lib/colour/resolve';
import type { Db } from './client';
import { asColourGroupKey } from './organize';
import { binders, cardColours, cards, pages, slots } from './schema';

export interface ColourTodo {
  cardId: string;
  imageUri: string | null;
}

// A card with no image is stored with this uri, so a later-arriving image still differs from it.
const NO_IMAGE_URI = '';

// Only cards in collection binders are worked on: template pockets and catalogue-only cards
// would make a first run measure thousands of cards nobody is sorting.
const needsReading = and(
  eq(binders.kind, 'collection'),
  or(
    isNull(cardColours.cardId),
    sql`${cardColours.imageUri} != coalesce(${cards.imageSmallUri}, ${NO_IMAGE_URI})`,
    sql`${cardColours.algorithmVersion} != ${ALGORITHM_VERSION}`,
  ),
);

export function listColourTodos(db: Db, limit?: number): ColourTodo[] {
  const query = db
    .selectDistinct({ cardId: cards.id, imageUri: cards.imageSmallUri })
    .from(slots)
    .innerJoin(pages, eq(slots.pageId, pages.id))
    .innerJoin(binders, eq(pages.binderId, binders.id))
    .innerJoin(cards, eq(slots.cardId, cards.id))
    .leftJoin(cardColours, eq(cardColours.cardId, cards.id))
    .where(needsReading)
    .orderBy(cards.id);
  return (limit === undefined ? query : query.limit(limit)).all();
}

export function countColourTodos(db: Db): number {
  const [row] = db
    .select({ total: sql<number>`count(distinct ${cards.id})` })
    .from(slots)
    .innerJoin(pages, eq(slots.pageId, pages.id))
    .innerJoin(binders, eq(pages.binderId, binders.id))
    .innerJoin(cards, eq(slots.cardId, cards.id))
    .leftJoin(cardColours, eq(cardColours.cardId, cards.id))
    .where(needsReading)
    .all();
  return row?.total ?? 0;
}

export function saveColourReading(
  db: Db,
  cardId: string,
  imageUri: string,
  reading: ArtReading | 'no-image',
  now: Date = new Date(),
): void {
  const values =
    reading === 'no-image'
      ? { status: 'no-image' as const, artGroup: null, hue: null, lightness: null }
      : { status: 'measured' as const, artGroup: reading.artGroup, hue: reading.hue, lightness: reading.lightness };
  const row = { imageUri, algorithmVersion: ALGORITHM_VERSION, computedAt: now, ...values };
  db.insert(cardColours)
    .values({ cardId, ...row })
    .onConflictDoUpdate({ target: cardColours.cardId, set: row })
    .run();
}

export function getColourOverride(db: Db, cardId: string): ColourGroupKey | null {
  const [row] = db
    .select({ override: cards.colourOverride })
    .from(cards)
    .where(eq(cards.id, cardId))
    .all();
  return asColourGroupKey(row?.override ?? null);
}

// Deliberately leaves binders.updated_at alone: a colour fix is not an edit to any binder.
export function setColourOverride(db: Db, cardId: string, group: ColourGroupKey | null): void {
  db.update(cards).set({ colourOverride: group }).where(eq(cards.id, cardId)).run();
}

/** A card's current colour group plus its own colour fix, for the card menu. */
export function getResolvedColourGroup(
  db: Db,
  cardId: string,
): { group: ResolvedGroup; override: ColourGroupKey | null } {
  const [row] = db
    .select({
      name: cards.name,
      supertype: cards.supertype,
      rarity: cards.rarity,
      types: cards.types,
      imageSmallUri: cards.imageSmallUri,
      colourOverride: cards.colourOverride,
      status: cardColours.status,
      artGroup: cardColours.artGroup,
      hue: cardColours.hue,
      lightness: cardColours.lightness,
    })
    .from(cards)
    .leftJoin(cardColours, eq(cardColours.cardId, cards.id))
    .where(eq(cards.id, cardId))
    .all();
  if (!row) throw new Error(`card ${cardId} not found`);
  const reading: StoredReading | null =
    row.status === null
      ? null
      : row.status === 'no-image'
        ? { status: 'no-image' }
        : {
            status: 'measured',
            artGroup: asColourGroupKey(row.artGroup),
            hue: row.hue,
            lightness: row.lightness ?? 0,
          };
  const override = asColourGroupKey(row.colourOverride);
  const group = resolveColourGroup(
    { name: row.name, supertype: row.supertype, rarity: row.rarity, types: row.types, hasImage: row.imageSmallUri != null },
    reading,
    override,
  );
  return { group, override };
}
