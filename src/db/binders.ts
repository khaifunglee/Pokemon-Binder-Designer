import { asc, count, desc, eq, inArray, isNotNull, max } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';

import { layoutSpec } from '../lib/binder/layout';
import { copyName } from '../lib/binder/names';
import { buildBinder, buildPages } from '../lib/binder/provision';
import type { NewBinderInput } from '../lib/binder/provision';
import { assertCollectionBinder } from './binderGuards';
import { assertGrowthFitsSync, type Tx } from './appendPages';
import type { Db } from './client';
import { binders, pages, slots } from './schema';
import type { BinderRow, PageRow, SlotRow, VisualTheme } from './schema';

/** Pages have 3 columns, so 500 rows bind 1,500 parameters. */
const PAGE_INSERT_CHUNK_SIZE = 500;

/**
 * One multi-row INSERT binds rows x columns parameters, and SQLite refuses a
 * statement past its bound-parameter limit (a 5,000-pocket binder's slots would
 * need 40,000). Insert in chunks inside the caller's synchronous transaction,
 * so a failure in any chunk still rolls back the whole write.
 */
function insertInChunks<T extends typeof pages | typeof slots>(
  tx: Tx,
  table: T,
  rows: T['$inferInsert'][],
  chunkSize: number,
): void {
  for (let start = 0; start < rows.length; start += chunkSize) {
    tx.insert(table).values(rows.slice(start, start + chunkSize)).run();
  }
}

export async function createBinder(
  db: Db,
  input: NewBinderInput,
): Promise<BinderRow> {
  const provision = buildBinder(input, randomUUID);
  // Sync callback: expo-sqlite commits as soon as the callback returns, so nothing inside may await.
  db.transaction((tx) => {
    assertGrowthFitsSync(tx, null, provision.pages.length, layoutSpec(input.layout).slotsPerPage);
    tx.insert(binders).values(provision.binder).run();
    insertInChunks(tx, pages, provision.pages, PAGE_INSERT_CHUNK_SIZE);
    // One page of slots per insert.
    insertInChunks(tx, slots, provision.slots, layoutSpec(input.layout).slotsPerPage);
  });
  return provision.binder as BinderRow;
}

export async function listBinders(db: Db): Promise<BinderRow[]> {
  return db.select().from(binders).orderBy(desc(binders.updatedAt));
}

export interface BinderPatch {
  name?: string;
  visualTheme?: VisualTheme | null;
  variantStacking?: boolean;
  sortStrategy?: BinderRow['sortStrategy'];
}

export async function updateBinder(
  db: Db,
  binderId: string,
  patch: BinderPatch,
): Promise<void> {
  await db
    .update(binders)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(binders.id, binderId));
}

export async function deleteBinder(db: Db, binderId: string): Promise<void> {
  // FK cascades (PRAGMA foreign_keys=ON) remove pages and slots.
  await db.delete(binders).where(eq(binders.id, binderId));
}

export async function addPages(
  db: Db,
  binderId: string,
  count = 1,
): Promise<PageRow[]> {
  // Reads inside the transaction too: two quick taps can't both claim the same page index.
  return db.transaction((tx) => {
    const [binder] = tx.select().from(binders).where(eq(binders.id, binderId)).all();
    if (!binder) throw new Error(`binder ${binderId} not found`);
    assertCollectionBinder(binder);

    const [{ maxIndex }] = tx
      .select({ maxIndex: max(pages.pageIndex) })
      .from(pages)
      .where(eq(pages.binderId, binderId))
      .all();
    const nextIndex = (maxIndex ?? -1) + 1;
    assertGrowthFitsSync(tx, binderId, count, layoutSpec(binder.layout).slotsPerPage);

    const built = buildPages(binder.layout, binderId, nextIndex, count, randomUUID);
    tx.insert(pages).values(built.pages).run();
    tx.insert(slots).values(built.slots).run();
    tx.update(binders)
      .set({ updatedAt: new Date() })
      .where(eq(binders.id, binderId))
      .run();
    return built.pages;
  });
}

export async function duplicateBinder(
  db: Db,
  binderId: string,
): Promise<BinderRow> {
  const [source] = db.select().from(binders).where(eq(binders.id, binderId)).all();
  if (!source) throw new Error(`binder ${binderId} not found`);
  // Templates have no Duplicate option (D29); a copy would be a second view of the same scope.
  assertCollectionBinder(source);

  const sourcePages = db.select().from(pages).where(eq(pages.binderId, binderId)).all();
  const sourceSlots = sourcePages.length
    ? db
        .select()
        .from(slots)
        .where(inArray(slots.pageId, sourcePages.map((p) => p.id)))
        .all()
    : [];

  const now = new Date();
  const copy: BinderRow = {
    ...source,
    id: randomUUID(),
    name: copyName(source.name),
    createdAt: now,
    updatedAt: now,
  };
  const pageIdMap = new Map(sourcePages.map((p) => [p.id, randomUUID()]));
  const copiedPages: PageRow[] = sourcePages.map((p) => ({
    ...p,
    id: pageIdMap.get(p.id)!,
    binderId: copy.id,
  }));
  const copiedSlots: SlotRow[] = sourceSlots.map((s) => ({
    ...s,
    id: randomUUID(),
    pageId: pageIdMap.get(s.pageId)!,
  }));

  db.transaction((tx) => {
    assertGrowthFitsSync(tx, null, copiedPages.length, layoutSpec(copy.layout).slotsPerPage);
    tx.insert(binders).values(copy).run();
    insertInChunks(tx, pages, copiedPages, PAGE_INSERT_CHUNK_SIZE);
    // One page of slots per insert.
    insertInChunks(tx, slots, copiedSlots, layoutSpec(copy.layout).slotsPerPage);
  });
  return copy;
}

export interface BinderDetail {
  binder: BinderRow;
  pages: PageRow[];
  /** Keyed by page id, each list ordered by slotIndex. */
  slotsByPage: Map<string, SlotRow[]>;
}

export async function getBinderDetail(
  db: Db,
  binderId: string,
): Promise<BinderDetail | null> {
  const [binder] = await db
    .select()
    .from(binders)
    .where(eq(binders.id, binderId));
  if (!binder) return null;

  const binderPages = await db
    .select()
    .from(pages)
    .where(eq(pages.binderId, binderId))
    .orderBy(asc(pages.pageIndex));
  const allSlots = binderPages.length
    ? await db
        .select()
        .from(slots)
        .where(inArray(slots.pageId, binderPages.map((p) => p.id)))
        .orderBy(asc(slots.slotIndex))
    : [];

  const slotsByPage = new Map<string, SlotRow[]>(
    binderPages.map((p) => [p.id, []]),
  );
  for (const slot of allSlots) slotsByPage.get(slot.pageId)?.push(slot);

  return { binder, pages: binderPages, slotsByPage };
}

/** Filled pockets per binder in one grouped query, for the home list (watch `slots` and `pages`). */
export function placedCardCountsQuery(db: Db) {
  return db
    .select({ binderId: pages.binderId, placed: count() })
    .from(slots)
    .innerJoin(pages, eq(slots.pageId, pages.id))
    .where(isNotNull(slots.cardId))
    .groupBy(pages.binderId);
}
