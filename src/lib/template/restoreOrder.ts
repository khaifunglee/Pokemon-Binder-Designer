import { fnv1a32 } from '../binder/fingerprint';
import type { DiffPocket } from '../binder/diff';
import type { TemplatePocket } from './ownership';
import { pocketKeyId, type PocketKey } from './pockets';

export interface RestoreOrderPlan {
  /** order[i] is the pocket whose contents belong at ordinal i. */
  order: TemplatePocket[];
  diffPockets: DiffPocket[];
  /** newOrdinal -> oldOrdinal, occupied pockets only. */
  targetSources: Map<number, number>;
}

/**
 * `pockets` must be in current ordinal order. In-scope pockets go to their natural
 * position; out-of-scope pockets (including `none` and later duplicates of a key,
 * which a restored backup could contain) go last in their current relative order.
 */
export function restoreOrderPlan(
  pockets: readonly TemplatePocket[],
  natural: readonly PocketKey[],
): RestoreOrderPlan {
  const naturalIndexById = new Map<string, number>();
  natural.forEach((key, index) => {
    const id = pocketKeyId(key);
    // 'none' never matches anything, even if a caller passes it.
    if (key.kind !== 'none' && !naturalIndexById.has(id)) naturalIndexById.set(id, index);
  });

  const inScope: { pocket: TemplatePocket; naturalIndex: number }[] = [];
  const outOfScope: TemplatePocket[] = [];
  const claimed = new Set<string>();
  for (const pocket of pockets) {
    const id = pocketKeyId(pocket.key);
    const naturalIndex = pocket.key.kind === 'none' ? undefined : naturalIndexById.get(id);
    if (naturalIndex === undefined || claimed.has(id)) {
      outOfScope.push(pocket);
    } else {
      claimed.add(id);
      inScope.push({ pocket, naturalIndex });
    }
  }
  inScope.sort((a, b) => a.naturalIndex - b.naturalIndex);

  const order = [...inScope.map((entry) => entry.pocket), ...outOfScope];
  // Acknowledged (seen) means physically sleeved, so that is what the diff moves.
  const diffPockets = pockets.map((pocket, index) => ({
    ordinal: index,
    occupied: pocket.seenCardId !== null,
  }));
  const targetSources = new Map<number, number>();
  order.forEach((pocket, newOrdinal) => {
    if (pocket.seenCardId !== null) targetSources.set(newOrdinal, pocket.ordinal);
  });
  return { order, diffPockets, targetSources };
}

/**
 * Digest of the catalogue's natural pocket order. A Restore order plan is built against it,
 * so a plan goes stale when the order changes (e.g. a set's release date), not only when
 * the binder's slots do.
 */
export function naturalOrderFingerprint(natural: readonly PocketKey[]): string {
  const canonical = JSON.stringify(natural.map(pocketKeyId));
  return fnv1a32(canonical).toString(16).padStart(8, '0');
}
