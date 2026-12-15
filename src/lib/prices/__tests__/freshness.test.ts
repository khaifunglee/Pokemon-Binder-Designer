import { stalePriceIds } from '../freshness';

const HOUR = 60 * 60 * 1000;
const TTL = 24 * HOUR;
const now = new Date('2026-12-15T12:00:00Z');
const hoursAgo = (h: number) => new Date(now.getTime() - h * HOUR);

describe('stalePriceIds', () => {
  it('treats a null checkedAt as stale', () => {
    expect(stalePriceIds([{ id: 'a', priceCheckedAt: null }], now, TTL)).toEqual(['a']);
  });

  it('treats a card checked 23h ago as fresh', () => {
    expect(stalePriceIds([{ id: 'a', priceCheckedAt: hoursAgo(23) }], now, TTL)).toEqual([]);
  });

  it('treats a card checked 25h ago as stale', () => {
    expect(stalePriceIds([{ id: 'a', priceCheckedAt: hoursAgo(25) }], now, TTL)).toEqual(['a']);
  });

  it('keeps input order', () => {
    const cards = [
      { id: 'c', priceCheckedAt: null },
      { id: 'b', priceCheckedAt: hoursAgo(1) },
      { id: 'a', priceCheckedAt: hoursAgo(30) },
    ];
    expect(stalePriceIds(cards, now, TTL)).toEqual(['c', 'a']);
  });
});
