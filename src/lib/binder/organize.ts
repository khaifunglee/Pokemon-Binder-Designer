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
 * way. Pure; the DB layer applies the plan transactionally under the
 * shuffle overlay.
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
