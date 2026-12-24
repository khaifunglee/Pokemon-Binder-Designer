import { showsOldPriceNote, stalePriceIds } from '../freshness';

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

  it('treats a card checked exactly 24h ago as stale', () => {
    expect(stalePriceIds([{ id: 'a', priceCheckedAt: hoursAgo(24) }], now, TTL)).toEqual(['a']);
  });

  it('treats a card checked 1ms under 24h ago as fresh', () => {
    const justUnder = new Date(now.getTime() - TTL + 1);
    expect(stalePriceIds([{ id: 'a', priceCheckedAt: justUnder }], now, TTL)).toEqual([]);
  });

  it('treats a card checked at this exact instant as fresh', () => {
    expect(stalePriceIds([{ id: 'a', priceCheckedAt: now }], now, TTL)).toEqual([]);
  });

  it('returns an empty list for no cards', () => {
    expect(stalePriceIds([], now, TTL)).toEqual([]);
  });
});

describe('showsOldPriceNote', () => {
  const state = { refreshing: false, failed: false };

  it('shows once the oldest price is past the TTL', () => {
    expect(showsOldPriceNote(hoursAgo(25), now, TTL, state)).toBe(true);
    expect(showsOldPriceNote(hoursAgo(23), now, TTL, state)).toBe(false);
  });

  it('stays quiet without a price, during a refresh, and after a failed one', () => {
    expect(showsOldPriceNote(null, now, TTL, state)).toBe(false);
    expect(showsOldPriceNote(hoursAgo(25), now, TTL, { ...state, refreshing: true })).toBe(false);
    expect(showsOldPriceNote(hoursAgo(25), now, TTL, { ...state, failed: true })).toBe(false);
  });
});
