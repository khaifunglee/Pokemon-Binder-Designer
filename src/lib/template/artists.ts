// Artist names in the catalogue are inconsistent (spacing, case, joint credits),
// so artist templates match on a normalised key rather than the raw string.

const DIRECTOR_PREFIX = /^Direc\.\s+/;

export function splitCredits(illustrator: string | null): string[] {
  // Check the whole string first: splitting 'N/A' on '/' would yield 'N' and 'A'.
  if (illustrator === null || illustrator.trim().toLowerCase() === 'n/a') return [];
  return illustrator
    .split('/')
    .map((part) => part.trim().replace(DIRECTOR_PREFIX, '').trim())
    .filter((part) => part !== '');
}

export function artistKey(name: string): string {
  return name.toLowerCase().replace(/[\s.]/g, '');
}

export interface ArtistEntry {
  key: string;
  name: string;
  cardCount: number;
}

export function buildArtistIndex(illustrators: readonly (string | null)[]): ArtistEntry[] {
  // Map keys come from catalogue text; a Map avoids prototype-key pitfalls of plain objects.
  const spellingCounts = new Map<string, Map<string, number>>();
  const cardCounts = new Map<string, number>();

  for (const illustrator of illustrators) {
    const keysSeenOnCard = new Set<string>();
    for (const name of splitCredits(illustrator)) {
      const key = artistKey(name);
      if (key === '') continue;
      const spellings = spellingCounts.get(key) ?? new Map<string, number>();
      spellings.set(name, (spellings.get(name) ?? 0) + 1);
      spellingCounts.set(key, spellings);
      keysSeenOnCard.add(key);
    }
    for (const key of keysSeenOnCard) {
      cardCounts.set(key, (cardCounts.get(key) ?? 0) + 1);
    }
  }

  const entries: ArtistEntry[] = [];
  for (const [key, spellings] of spellingCounts) {
    const ranked = [...spellings].sort(
      ([nameA, countA], [nameB, countB]) => countB - countA || nameA.localeCompare(nameB),
    );
    entries.push({ key, name: ranked[0][0], cardCount: cardCounts.get(key) ?? 0 });
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name));
}

export function cardHasArtist(illustrator: string | null, key: string): boolean {
  return splitCredits(illustrator).some((name) => artistKey(name) === key);
}
