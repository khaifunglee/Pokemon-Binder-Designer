import type { SortStrategy } from '../../db/schema';
import { normaliseGroupOrder, RARITY_GROUP_KEYS, tailKeys } from './groupKeys';
import { compareMasterSet, energyGroupKey, rarityBucket, sortEntries } from './sort';
import type { SortableEntry } from './sort';

/**
 * Auto-organize planning. Strategies produce a *sequence* of pocket
 * contents and the plan maps that sequence onto the binder's pockets.
 * Every collection-binder sort is packed: there are no pockets for
 * missing cards. The only intentional empties are page-break padding, so
 * each category (colour, rarity) or set (master-set) starts on a fresh
 * page; that's kept on purpose because real binders are laid out that
 * way. Pure; the user previews the plan, then taps Apply and the DB layer
 * writes it transactionally while the card-move animation plays.
 */

export interface PocketContents {
  cardId: string;
  variant: string | null;
  condition: string | null;
}

export interface OrganizeSlot {
  slotId: string;
  /** Contents, or null for an empty pocket. */
  contents: PocketContents | null;
  /** Sort metadata for filled pockets (join with cards/sets). */
  sortable: Omit<SortableEntry, 'slotId'> | null;
}

export interface OrganizeChange {
  slotId: string;
  contents: PocketContents | null;
}

export interface SequenceContext {
  slotsPerPage: number;
}

function padToPageBreak(seq: (SortableEntry | null)[], slotsPerPage: number): void {
  if (seq.length === 0) return;
  while (seq.length % slotsPerPage !== 0) seq.push(null);
}

function trimTrailingNulls(seq: (SortableEntry | null)[]): (SortableEntry | null)[] {
  let end = seq.length;
  while (end > 0 && seq[end - 1] === null) end--;
  return seq.slice(0, end);
}

export interface GroupSpan {
  key: string;
  /** Sequence index of the group's first card. */
  start: number;
  /** Sequence index after the group's last card (end exclusive). */
  end: number;
}

export interface SequenceResult {
  sequence: (SortableEntry | null)[];
  /** Spans of the filled positions per group; empty for ungrouped sorts. */
  groups: GroupSpan[];
}

/** Groups in `orderedKeys` order, each starting on a fresh page; empty groups add nothing. */
function groupedSequence(
  entries: SortableEntry[],
  keyOf: (e: SortableEntry) => string,
  orderedKeys: readonly string[],
  strategy: SortStrategy,
  slotsPerPage: number,
): SequenceResult {
  const byKey = new Map<string, SortableEntry[]>();
  for (const e of entries) {
    const key = keyOf(e);
    const list = byKey.get(key) ?? [];
    list.push(e);
    byKey.set(key, list);
  }
  const sequence: (SortableEntry | null)[] = [];
  const groups: GroupSpan[] = [];
  for (const key of orderedKeys) {
    const members = byKey.get(key);
    if (!members || members.length === 0) continue;
    padToPageBreak(sequence, slotsPerPage);
    const start = sequence.length;
    sequence.push(...sortEntries(members, strategy));
    groups.push({ key, start, end: sequence.length });
  }
  return { sequence, groups };
}

/**
 * The target pocket-contents sequence for a strategy, always packed:
 * - master-set: owned cards in release / set / collector order; each set
 *   starts on a fresh page.
 * - pokedex: dex order, non-Pokémon after, no page breaks.
 * - energy-type / colour-gradient / rarity: groups in the saved group order
 *   (then the fixed tail groups), each group starting on a fresh page.
 */
export function buildSequence(
  entries: SortableEntry[],
  strategy: Exclude<SortStrategy, 'custom'>,
  ctx: SequenceContext & { groupOrder?: readonly string[] },
): SequenceResult {
  const { slotsPerPage } = ctx;

  if (strategy === 'energy-type' || strategy === 'colour-gradient' || strategy === 'rarity') {
    const orderedKeys = [...normaliseGroupOrder(strategy, ctx.groupOrder), ...tailKeys(strategy)];
    const keyOf =
      strategy === 'energy-type'
        ? energyGroupKey
        : strategy === 'colour-gradient'
          ? (e: SortableEntry) => e.colour?.group ?? 'pending'
          : (e: SortableEntry) => RARITY_GROUP_KEYS[rarityBucket(e.rarity)];
    const { sequence, groups } = groupedSequence(entries, keyOf, orderedKeys, strategy, slotsPerPage);
    return { sequence: trimTrailingNulls(sequence), groups };
  }
  if (strategy === 'pokedex') {
    return { sequence: sortEntries(entries, 'pokedex'), groups: [] };
  }

  // master-set
  const seq: (SortableEntry | null)[] = [];
  let previousSetId: string | null = null;
  for (const e of [...entries].sort(compareMasterSet)) {
    if (previousSetId !== null && e.setId !== previousSetId) {
      padToPageBreak(seq, slotsPerPage);
    }
    seq.push(e);
    previousSetId = e.setId;
  }
  return { sequence: trimTrailingNulls(seq), groups: [] };
}

/**
 * Map a sequence onto the binder's pockets in page order and emit only
 * the pockets whose contents change. The caller must ensure there are
 * at least `sequence.length` pockets (adding pages).
 */
export function planFromSequence(
  slots: OrganizeSlot[],
  sequence: (SortableEntry | null)[],
): OrganizeChange[] {
  const contentsBySlot = new Map(slots.map((s) => [s.slotId, s.contents] as const));

  const changes: OrganizeChange[] = [];
  for (let i = 0; i < slots.length; i++) {
    const target = slots[i];
    const entry = i < sequence.length ? sequence[i] : null;
    const newContents = entry === null ? null : (contentsBySlot.get(entry.slotId) ?? null);
    const old = target.contents;
    const same =
      (old === null && newContents === null) ||
      (old !== null &&
        newContents !== null &&
        old.cardId === newContents.cardId &&
        old.variant === newContents.variant &&
        old.condition === newContents.condition);
    if (!same) changes.push({ slotId: target.slotId, contents: newContents });
  }
  return changes;
}

/**
 * A re-sort worked out but not yet written: what each pocket holds now, what it will
 * hold, and enough context to apply it later only if the binder hasn't changed.
 * The preview, the move list and Apply all read this one shape.
 */
export interface OrganizePlan {
  binderId: string;
  strategy: Exclude<SortStrategy, 'custom'>;
  /** The full group order used (grouped sorts only); null for ungrouped sorts. */
  groupOrder: string[] | null;
  /** pocketFingerprint(current): Apply refuses the plan when the binder no longer matches. */
  fingerprint: string;
  slotsPerPage: number;
  pagesToAdd: number;
  /** Contents per existing ordinal (page order), null = empty pocket. */
  current: (PocketContents | null)[];
  /** Contents per ordinal after the re-sort, including the pockets of added pages. */
  target: (PocketContents | null)[];
  /** For each target ordinal, the current ordinal its contents came from (null = empty). */
  targetSource: (number | null)[];
  groups: GroupSpan[];
  /** Filled target pockets whose contents came from a different ordinal. */
  movedCount: number;
  /** Filled pockets still waiting for a colour reading (colour-gradient only, else 0). */
  pendingColourCount: number;
}

export interface PlanTargets {
  pagesToAdd: number;
  target: (PocketContents | null)[];
  targetSource: (number | null)[];
  movedCount: number;
}

/**
 * Lays a sequence onto the binder's pockets by ordinal (slot rows in page order),
 * adding whole pages when the sequence runs past the last pocket. Every pocket past
 * the end of the sequence is emptied.
 */
export function targetsFromSequence(
  slots: readonly OrganizeSlot[],
  sequence: readonly (SortableEntry | null)[],
  slotsPerPage: number,
): PlanTargets {
  const ordinalBySlotId = new Map(slots.map((slot, ordinal) => [slot.slotId, ordinal] as const));
  const pagesToAdd = Math.max(0, Math.ceil((sequence.length - slots.length) / slotsPerPage));
  const pocketCount = slots.length + pagesToAdd * slotsPerPage;

  const target: (PocketContents | null)[] = [];
  const targetSource: (number | null)[] = [];
  let movedCount = 0;
  for (let ordinal = 0; ordinal < pocketCount; ordinal++) {
    const entry = ordinal < sequence.length ? sequence[ordinal] : null;
    if (entry === null) {
      target.push(null);
      targetSource.push(null);
      continue;
    }
    const source = ordinalBySlotId.get(entry.slotId);
    if (source === undefined) {
      throw new Error('organize sequence names a pocket the binder does not have');
    }
    target.push(slots[source].contents);
    targetSource.push(source);
    if (source !== ordinal) movedCount++;
  }
  return { pagesToAdd, target, targetSource, movedCount };
}

function sameContents(a: PocketContents, b: PocketContents): boolean {
  return a.cardId === b.cardId && a.variant === b.variant && a.condition === b.condition;
}

/**
 * Data-loss guard: every filled current pocket must land in exactly one target pocket,
 * holding exactly what it holds now. A plan that fails this would blank a pocket, so
 * the caller throws before writing anything.
 */
export function assertPlanKeepsEveryCard(
  current: readonly (PocketContents | null)[],
  target: readonly (PocketContents | null)[],
  targetSource: readonly (number | null)[],
): void {
  if (target.length !== targetSource.length) {
    throw new Error('organize plan target and targetSource differ in length');
  }
  const placed = new Array<boolean>(current.length).fill(false);
  for (let ordinal = 0; ordinal < target.length; ordinal++) {
    const contents = target[ordinal];
    const source = targetSource[ordinal];
    if (source === null) {
      if (contents !== null) throw new Error('organize plan fills a pocket with no source');
      continue;
    }
    const sourceContents = source >= 0 && source < current.length ? current[source] : null;
    if (sourceContents === null) {
      throw new Error('organize plan takes a card from an empty or missing pocket');
    }
    if (placed[source]) throw new Error('organize plan places one pocket twice');
    if (contents === null || !sameContents(contents, sourceContents)) {
      throw new Error('organize plan target does not match its source pocket');
    }
    placed[source] = true;
  }
  current.forEach((contents, ordinal) => {
    if (contents !== null && !placed[ordinal]) throw new Error('organize plan would drop a card');
  });
}
