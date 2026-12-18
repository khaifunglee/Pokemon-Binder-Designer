import type { CardRow } from '../../db/schema';
import type { TemplatePocket } from './ownership';

export interface PocketEntry {
  slotId: string;
  card: CardRow;
  /** Set only for master-set pockets, which are one per variant. */
  variant: string | null;
}

export interface SetupSection {
  title: string;
  data: PocketEntry[];
}

/** One section per set, oldest release first; pockets keep their binder order inside a set. */
export function buildSetupSections(
  pockets: readonly TemplatePocket[],
  cards: ReadonlyMap<string, CardRow>,
  sets: ReadonlyMap<string, { name: string; releaseDate: string }>,
): SetupSection[] {
  const entriesBySet = new Map<string, PocketEntry[]>();
  for (const pocket of pockets) {
    if (pocket.key.kind !== 'card') continue;
    const card = cards.get(pocket.key.cardId);
    if (!card) continue;
    const entries = entriesBySet.get(card.setId) ?? [];
    entries.push({ slotId: pocket.slotId, card, variant: pocket.key.variant });
    entriesBySet.set(card.setId, entries);
  }
  return [...entriesBySet.entries()]
    .map(([setId, data]) => ({
      title: sets.get(setId)?.name ?? setId,
      releaseDate: sets.get(setId)?.releaseDate ?? '',
      data,
    }))
    // Unknown release dates ('') go last, matching the species ordering.
    .sort((a, b) =>
      a.releaseDate === b.releaseDate
        ? a.title.localeCompare(b.title)
        : a.releaseDate === ''
          ? 1
          : b.releaseDate === ''
            ? -1
            : a.releaseDate < b.releaseDate
              ? -1
              : 1,
    )
    .map(({ title, data }) => ({ title, data }));
}
