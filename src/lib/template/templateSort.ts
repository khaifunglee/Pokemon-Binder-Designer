import type { SortStrategy } from '../../db/schema';
import { buildSequence } from '../binder/organize';
import type { OrganizeSlot, SequenceContext, SequenceResult } from '../binder/organize';
import type { SortableEntry } from '../binder/sort';
import { pocketKeyId, type PocketKey } from './pockets';

/**
 * The sort sequence for a flexible (artist / Pokémon) template binder. Every filled pocket
 * sorts, owned or missing: ownership is not an input, so a sort never changes it. Reuses the
 * collection-binder strategies; only Release order (master-set) differs, being the template's
 * natural order. Pure: no React or DB imports.
 *
 * - The first pocket per natural key is in scope; a pocket whose key left the scope, or a
 *   second pocket for the same key, is out of scope and goes after the sequence in its
 *   current order (as Restore order does).
 * - Empty pockets contribute nothing, so filler gaps are packed out.
 */
export function templateSortSequence(
  slots: readonly OrganizeSlot[],
  natural: readonly PocketKey[],
  strategy: Exclude<SortStrategy, 'custom'>,
  ctx: SequenceContext & { groupOrder?: readonly string[] },
): SequenceResult {
  const naturalIndex = new Map<string, number>();
  natural.forEach((key, index) => {
    const id = pocketKeyId(key);
    if (!naturalIndex.has(id)) naturalIndex.set(id, index);
  });

  const inScope: { entry: SortableEntry; naturalIndex: number }[] = [];
  const outOfScope: SortableEntry[] = [];
  const claimed = new Set<string>();
  for (const slot of slots) {
    if (slot.contents === null || slot.sortable === null) continue;
    const entry: SortableEntry = { slotId: slot.slotId, ...slot.sortable };
    const id = pocketKeyId({ kind: 'card', cardId: slot.contents.cardId, variant: slot.contents.variant });
    const index = naturalIndex.get(id);
    if (index === undefined || claimed.has(id)) {
      outOfScope.push(entry);
      continue;
    }
    claimed.add(id);
    inScope.push({ entry, naturalIndex: index });
  }

  if (strategy === 'master-set') {
    const sequence = [...inScope]
      .sort((a, b) => a.naturalIndex - b.naturalIndex)
      .map((item) => item.entry);
    return { sequence: [...sequence, ...outOfScope], groups: [] };
  }

  // buildSequence already trims trailing padding, so out-of-scope pockets follow straight on
  // and the group spans stay valid.
  const { sequence, groups } = buildSequence(
    inScope.map((item) => item.entry),
    strategy,
    ctx,
  );
  return { sequence: [...sequence, ...outOfScope], groups };
}
