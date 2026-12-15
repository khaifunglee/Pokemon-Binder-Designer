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
