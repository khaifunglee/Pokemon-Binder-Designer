import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';

import {
  dottedSetIdForms,
  escapeLike,
  foldText,
  likePattern,
  numberForms,
  parseSearchQuery,
  setIdForms,
} from '../lib/search';
import type { Db } from './client';
import { cards, sets } from './schema';
import type { CardRow } from './schema';
import { chunk } from './variantSources';

/**
 * Hides sets that synced with no cards: TCGdex lists a few (e.g. Jumbo
 * cards) that have no card data at all. Sets not downloaded yet stay.
 */
export const browsableSet = sql`NOT (${sets.cardsIngestedAt} IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM ${cards} WHERE ${cards.setId} = ${sets.id}))`;


/**
 * Card numbers are text ("025a", "TG12"); numeric-first ordering matches
 * the printed set order far better than plain lexicographic.
 */
const numberOrder = [
  asc(sql`CAST(${cards.number} AS INTEGER)`),
  asc(cards.number),
];

export async function listSetCards(db: Db, setId: string): Promise<CardRow[]> {
  return db
    .select()
    .from(cards)
    .where(eq(cards.setId, setId))
    .orderBy(...numberOrder);
}

/**
 * SQLite's LIKE is only ASCII case-insensitive and treats ’ and ' as different characters, so é/É
 * and curly apostrophes are folded in SQL to match the JS fold of the query (`foldText`).
 * Audited against a full sync (cards and sets): é is the only accented letter in the catalogue.
 * Re-check this when a new language or set family is added.
 */
const folded = (column: SQL | typeof cards.name | typeof sets.name): SQL =>
  sql`replace(replace(replace(replace(${column}, 'é', 'e'), 'É', 'E'), '’', ''''), '‘', '''')`;

export interface CardSearchFilter {
  name?: string;
  setId?: string;
  limit?: number;
  offset?: number;
}

/** Searches ingested cards only (offline-first: no network fallback). */
export async function searchCards(
  db: Db,
  filter: CardSearchFilter,
): Promise<CardRow[]> {
  const conds = [];
  const pattern = likePattern(foldText(filter.name ?? ''));
  if (pattern !== null) {
    conds.push(sql`${folded(cards.name)} LIKE ${pattern} ESCAPE '\\'`);
  }
  if (filter.setId) conds.push(eq(cards.setId, filter.setId));

  return db
    .select()
    .from(cards)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(asc(cards.name), ...numberOrder)
    .limit(filter.limit ?? 100)
    .offset(filter.offset ?? 0);
}

export interface CardSearchHit {
  card: CardRow;
  setName: string;
  setReleaseDate: string;
}

/** Matches a set whose id is one of these lowercase forms. */
const setIdIn = (forms: string[]): SQL =>
  sql`LOWER(${sets.id}) IN (${sql.join(forms.map((form) => sql`${form}`), sql`, `)})`;

/**
 * Search by name, set name, set code and collector number, e.g. "seismitoad 105/086".
 * Every word must appear in the card name, set name or set code (a dotted word such as `sv3.5` may
 * instead be the set id); a number token must equal the card's number and `/total` the set's
 * printed total. Cards whose own name holds all the words come first, then newest set first.
 * Ingested cards only (offline-first).
 */
export async function searchCardsByQuery(
  db: Db,
  raw: string,
  limit = 50,
): Promise<CardSearchHit[]> {
  const { words, number, numberAsWord } = parseSearchQuery(raw);
  if (words.length === 0 && number === null) return [];

  const conds: SQL[] = [];
  const nameConds: SQL[] = [];
  for (const word of words) {
    const pattern = `%${escapeLike(word)}%`;
    const setIds = dottedSetIdForms(word);
    // A set id is not part of a card name, so it must not push name matches down the ranking.
    if (setIds === null) nameConds.push(sql`${folded(cards.name)} LIKE ${pattern} ESCAPE '\\'`);
    const textCond = sql`${folded(cards.name)} LIKE ${pattern} ESCAPE '\\'
      OR ${folded(sets.name)} LIKE ${pattern} ESCAPE '\\'
      OR ${sets.ptcgoCode} LIKE ${pattern} ESCAPE '\\'`;
    conds.push(setIds === null ? sql`(${textCond})` : sql`(${textCond} OR ${setIdIn(setIds)})`);
  }
  if (number !== null) {
    const forms = numberForms(number);
    const numberCond = sql`UPPER(${cards.number}) IN (${sql.join(forms.map((form) => sql`${form}`), sql`, `)})`;
    if (numberAsWord === null) {
      conds.push(numberCond);
    } else {
      // `sv3` or `151` may be a set code or set name rather than a collector number. Whole-word
      // matching keeps a bare "5" from hitting the set named "151".
      const exact = escapeLike(numberAsWord);
      const wordLike = (column: SQL) =>
        sql`(${column} LIKE ${exact} ESCAPE '\\' OR ${column} LIKE ${`${exact} %`} ESCAPE '\\'
          OR ${column} LIKE ${`% ${exact}`} ESCAPE '\\' OR ${column} LIKE ${`% ${exact} %`} ESCAPE '\\')`;
      conds.push(
        sql`(${numberCond}
          OR ${wordLike(folded(cards.name))}
          OR ${wordLike(folded(sets.name))}
          OR LOWER(${sets.ptcgoCode}) = ${numberAsWord}
          OR ${setIdIn(setIdForms(number))})`,
      );
    }
    if (number.total !== null) conds.push(sql`${sets.printedTotal} = ${number.total}`);
  }
  const nameRank =
    nameConds.length === 0
      ? // A bare integer in ORDER BY would be read as a column position.
        sql`(0 + 0)`
      : sql`CASE WHEN ${sql.join(nameConds, sql` AND `)} THEN 0 ELSE 1 END`;

  const rows = await db
    .select({
      card: cards,
      // Aliased: the node:sqlite test shim collapses duplicate column names in a join.
      setName: sql<string>`${sets.name}`.as('hit_set_name'),
      setReleaseDate: sql<string>`${sets.releaseDate}`.as('hit_set_release_date'),
    })
    .from(cards)
    .innerJoin(sets, eq(cards.setId, sets.id))
    .where(and(...conds))
    .orderBy(
      asc(nameRank),
      desc(sets.releaseDate),
      ...numberOrder,
    )
    .limit(limit);
  return rows.map((row) => ({
    card: row.card,
    setName: row.setName,
    setReleaseDate: row.setReleaseDate ?? '',
  }));
}

export async function getCard(db: Db, cardId: string): Promise<CardRow | null> {
  const [card] = await db.select().from(cards).where(eq(cards.id, cardId));
  return card ?? null;
}

export interface CardFaceInfo {
  name: string;
  number: string;
  imageSmallUri: string | null;
}

// Well under SQLite's bound-variable limit for one IN list.
const FACE_READ_CHUNK_SIZE = 500;

/**
 * Name, number and small image of each card, keyed by id; unknown ids are absent.
 * Synchronous so a screen can read a whole binder's faces in the same turn it builds a plan.
 */
export function readCardFacesSync(db: Db, cardIds: readonly string[]): Map<string, CardFaceInfo> {
  const faces = new Map<string, CardFaceInfo>();
  for (const ids of chunk([...new Set(cardIds)], FACE_READ_CHUNK_SIZE)) {
    const rows = db
      .select({ id: cards.id, name: cards.name, number: cards.number, imageSmallUri: cards.imageSmallUri })
      .from(cards)
      .where(inArray(cards.id, ids))
      .all();
    for (const { id, ...face } of rows) faces.set(id, face);
  }
  return faces;
}
