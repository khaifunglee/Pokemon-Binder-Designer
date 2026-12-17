import { asc, eq } from 'drizzle-orm';

import { pocketFingerprint } from '../lib/binder/fingerprint';
import { COLOUR_GROUP_KEYS, GROUPED_STRATEGIES, normaliseGroupOrder } from '../lib/binder/groupKeys';
import type { ColourGroupKey, GroupedStrategy } from '../lib/binder/groupKeys';
import { layoutSpec } from '../lib/binder/layout';
import { assertPlanKeepsEveryCard, buildSequence, targetsFromSequence } from '../lib/binder/organize';
import type { OrganizePlan, OrganizeSlot, PocketContents } from '../lib/binder/organize';
import type { SortableEntry } from '../lib/binder/sort';
import { resolveColourGroup } from '../lib/colour/resolve';
import type { StoredReading } from '../lib/colour/resolve';
import { appendPagesForSlotsSync, type Tx } from './appendPages';
import { assertCollectionBinder } from './binderGuards';
import type { Db } from './client';
import { binders, cardColours, cards, pages, sets, slots } from './schema';
import type { BinderRow, SortStrategy } from './schema';

export type { OrganizePlan } from '../lib/binder/organize';

export type ApplyResult = { status: 'applied'; changed: number } | { status: 'stale' };

type OrganizeStrategy = Exclude<SortStrategy, 'custom'>;

function isGroupedStrategy(strategy: OrganizeStrategy): strategy is GroupedStrategy {
  return GROUPED_STRATEGIES.some((grouped) => grouped === strategy);
}

// colour_override and art_group are plain text columns; an unknown key would match no
// group in buildSequence and the card would silently fall out of the sequence.
export function asColourGroupKey(value: string | null): ColourGroupKey | null {
  return COLOUR_GROUP_KEYS.find((key) => key === value) ?? null;
}

function readBinderSync(tx: Tx | Db, binderId: string): BinderRow {
  const [binder] = tx.select().from(binders).where(eq(binders.id, binderId)).all();
  if (!binder) throw new Error(`binder ${binderId} not found`);
  return binder;
}

function toContents(row: {
  cardId: string | null;
  variant: string | null;
  condition: string | null;
}): PocketContents | null {
  return row.cardId === null
    ? null
    : { cardId: row.cardId, variant: row.variant, condition: row.condition };
}

/** Each pocket's slot id and contents, in ordinal (page, then slot) order. */
function readPocketsSync(tx: Tx | Db, binderId: string): { slotId: string; contents: PocketContents | null }[] {
  return tx
    .select({ slotId: slots.id, cardId: slots.cardId, variant: slots.variant, condition: slots.condition })
    .from(slots)
    .innerJoin(pages, eq(slots.pageId, pages.id))
    .where(eq(pages.binderId, binderId))
    .orderBy(asc(pages.pageIndex), asc(slots.slotIndex))
    .all()
    .map((row) => ({ slotId: row.slotId, contents: toContents(row) }));
}

/** Pockets with the sort metadata of their card, including its resolved colour. */
function loadOrganizeSlotsSync(tx: Tx | Db, binderId: string): OrganizeSlot[] {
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
      { supertype, rarity: r.rarity, types, hasImage: r.imageSmallUri != null },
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

/** The plan plus the pockets it was built from (the move list needs their card names). */
export function prepareOrganizePlan(
  db: Db,
  binderId: string,
  strategy: OrganizeStrategy,
  groupOrder?: readonly string[],
): { plan: OrganizePlan; organizeSlots: OrganizeSlot[] } {
  const binder = readBinderSync(db, binderId);
  assertCollectionBinder(binder);

  const organizeSlots = loadOrganizeSlotsSync(db, binderId);
  const entries: SortableEntry[] = organizeSlots
    .filter((s) => s.contents !== null && s.sortable !== null)
    .map((s) => ({ slotId: s.slotId, ...s.sortable! }));

  const fullGroupOrder = isGroupedStrategy(strategy)
    ? normaliseGroupOrder(strategy, groupOrder ?? binder.groupOrder?.[strategy])
    : null;
  const { slotsPerPage } = layoutSpec(binder.layout);
  const { sequence, groups } = buildSequence(entries, strategy, {
    slotsPerPage,
    groupOrder: fullGroupOrder ?? undefined,
  });

  const current = organizeSlots.map((s) => s.contents);
  const { pagesToAdd, target, targetSource, movedCount } = targetsFromSequence(
    organizeSlots,
    sequence,
    slotsPerPage,
  );
  // Before any write: a plan that loses a pocket's card must never reach Apply.
  assertPlanKeepsEveryCard(current, target, targetSource);

  const pendingColourCount =
    strategy === 'colour-gradient'
      ? entries.filter((entry) => entry.colour?.group === 'pending').length
      : 0;

  return {
    plan: {
      binderId,
      strategy,
      groupOrder: fullGroupOrder,
      fingerprint: pocketFingerprint(current),
      slotsPerPage,
      pagesToAdd,
      current,
      target,
      targetSource,
      groups,
      movedCount,
      pendingColourCount,
    },
    organizeSlots,
  };
}

/**
 * Works out a re-sort without writing anything. For grouped sorts the order defaults
 * to the binder's saved order for that strategy.
 */
export function buildOrganizePlan(
  db: Db,
  binderId: string,
  strategy: OrganizeStrategy,
  groupOrder?: readonly string[],
): OrganizePlan {
  return prepareOrganizePlan(db, binderId, strategy, groupOrder).plan;
}

function samePocket(a: PocketContents | null, b: PocketContents | null): boolean {
  if (a === null || b === null) return a === b;
  return a.cardId === b.cardId && a.variant === b.variant && a.condition === b.condition;
}

/**
 * Writes a plan exactly as built, in one synchronous transaction: added pages, changed
 * pockets, then the strategy, group order and updated_at. If the binder's pockets no
 * longer match the plan's fingerprint it writes nothing and returns 'stale'.
 */
export function applyOrganizePlan(db: Db, plan: OrganizePlan): ApplyResult {
  return db.transaction((tx): ApplyResult => {
    const binder = readBinderSync(tx, plan.binderId);
    assertCollectionBinder(binder);

    const pockets = readPocketsSync(tx, plan.binderId);
    const current = pockets.map((p) => p.contents);
    if (pocketFingerprint(current) !== plan.fingerprint) return { status: 'stale' };
    // Checked against the stored pockets, so even a fingerprint collision can't drop a card.
    assertPlanKeepsEveryCard(current, plan.target, plan.targetSource);

    const slotIds = pockets.map((p) => p.slotId);
    if (plan.pagesToAdd > 0) {
      slotIds.push(...appendPagesForSlotsSync(tx, plan.binderId, plan.pagesToAdd * plan.slotsPerPage));
    }
    if (slotIds.length !== plan.target.length) {
      // Throwing rolls the added pages back with everything else.
      throw new Error('organize plan does not fit the binder');
    }

    let changed = 0;
    plan.target.forEach((after, ordinal) => {
      const before = ordinal < current.length ? current[ordinal] : null;
      if (samePocket(before, after)) return;
      tx.update(slots)
        .set(
          after === null
            ? { cardId: null, variant: null, condition: null }
            : { cardId: after.cardId, variant: after.variant, condition: after.condition },
        )
        .where(eq(slots.id, slotIds[ordinal]))
        .run();
      changed++;
    });

    const strategy = plan.strategy;
    tx.update(binders)
      .set({
        sortStrategy: strategy,
        updatedAt: new Date(),
        ...(isGroupedStrategy(strategy) && plan.groupOrder !== null
          ? { groupOrder: { ...(binder.groupOrder ?? {}), [strategy]: plan.groupOrder } }
          : {}),
      })
      .where(eq(binders.id, plan.binderId))
      .run();

    return { status: 'applied', changed };
  });
}

/** Pages an organize would add. BinderScreen's growth prompt uses it until the preview replaces it. */
export async function organizePageGrowth(
  db: Db,
  binderId: string,
  strategy: SortStrategy,
): Promise<number> {
  if (strategy === 'custom') return 0;
  return buildOrganizePlan(db, binderId, strategy).pagesToAdd;
}

/**
 * Re-sorts from the binder's current contents and writes the result straight away
 * (the move list's "Update anyway", and today's one-tap organize). Returns pockets changed.
 */
export async function autoOrganize(
  db: Db,
  binderId: string,
  strategy: SortStrategy,
): Promise<number> {
  if (strategy === 'custom') return 0;
  const result = applyOrganizePlan(db, buildOrganizePlan(db, binderId, strategy));
  // Built and applied in the same synchronous turn, so nothing can change the pockets in between.
  if (result.status === 'stale') throw new Error('organize plan went stale while applying');
  return result.changed;
}
