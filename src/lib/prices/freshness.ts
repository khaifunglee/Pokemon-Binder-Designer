/** Ids whose prices are missing or older than the TTL, in input order. */
export function stalePriceIds(
  cards: readonly { id: string; priceCheckedAt: Date | null }[],
  now: Date,
  ttlMs: number,
): string[] {
  return cards
    .filter((card) => card.priceCheckedAt === null || now.getTime() - card.priceCheckedAt.getTime() >= ttlMs)
    .map((card) => card.id);
}

/**
 * Whether to say the prices on screen are old. A card that came back without price data keeps
 * its earlier prices and is not asked again for a day, so no refresh or failure line covers it.
 */
export function showsOldPriceNote(
  oldestPriceAt: Date | null,
  now: Date,
  ttlMs: number,
  { refreshing, failed }: { refreshing: boolean; failed: boolean },
): boolean {
  if (oldestPriceAt === null || refreshing || failed) return false;
  return now.getTime() - oldestPriceAt.getTime() >= ttlMs;
}
