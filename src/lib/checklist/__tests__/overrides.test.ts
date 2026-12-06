import { reconcileOverrides, type OwnedState } from '../overrides';

const db = (entries: [string, OwnedState][]) => new Map(entries);

describe('reconcileOverrides', () => {
  it('drops an override once the database shows it and no write is pending', () => {
    const prev = new Map<string, OwnedState | null>([['k', { spares: true }]]);
    const next = reconcileOverrides(prev, db([['k', { spares: true }]]), new Map());
    expect(next.has('k')).toBe(false);
  });

  it('keeps an override while a later write for the row is still pending, even if the database matches', () => {
    // Taps: on, off, on. The first write's echo (on) matches the latest tap,
    // but the second write (off) hasn't landed yet: dropping now would flash "off".
    const prev = new Map<string, OwnedState | null>([['k', { spares: true }]]);
    const next = reconcileOverrides(prev, db([['k', { spares: true }]]), new Map([['k', 2]]));
    expect(next.get('k')).toEqual({ spares: true });
  });

  it('keeps an override the database does not match yet', () => {
    const prev = new Map<string, OwnedState | null>([['k', { spares: false }]]);
    const next = reconcileOverrides(prev, db([['k', { spares: true }]]), new Map());
    expect(next.get('k')).toEqual({ spares: false });
  });

  it('treats a null override (not owned) as confirmed when the row is gone', () => {
    const prev = new Map<string, OwnedState | null>([['k', null]]);
    expect(reconcileOverrides(prev, db([]), new Map()).has('k')).toBe(false);
  });

  it('returns the same map when nothing changes, so React skips the re-render', () => {
    const prev = new Map<string, OwnedState | null>([['k', { spares: false }]]);
    expect(reconcileOverrides(prev, db([['k', { spares: true }]]), new Map())).toBe(prev);
  });
});
