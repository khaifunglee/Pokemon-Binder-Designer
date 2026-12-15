import { ownedLookupFrom, type TemplatePocket } from '../ownership';
import {
  computeTemplateStats,
  priceTargetIds,
  type StoredPrice,
  type TemplateStatsInput,
} from '../stats';

function pocket(slotId: string, ordinal: number, overrides: Partial<TemplatePocket>): TemplatePocket {
  return {
    slotId,
    ordinal,
    key: { kind: 'none' },
    chaseCardId: null,
    seenCardId: null,
    ...overrides,
  };
}

const cardPocket = (slotId: string, ordinal: number, cardId: string, variant: string | null) =>
  pocket(slotId, ordinal, { key: { kind: 'card', cardId, variant } });

const dexPocket = (slotId: string, ordinal: number, dex: number, chaseCardId: string | null) =>
  pocket(slotId, ordinal, { key: { kind: 'dex', dex }, chaseCardId });

const price = (variant: string, usd: number, fetchedAt = new Date('2026-12-10T00:00:00Z')): StoredPrice => ({
  variant,
  usd,
  fetchedAt,
});

const CHECKED = new Date('2026-12-10T00:00:00Z');

function input(overrides: Partial<TemplateStatsInput>): TemplateStatsInput {
  return {
    pockets: [],
    outOfScope: new Set(),
    shownCardId: new Map(),
    owned: ownedLookupFrom([]),
    pricesByCard: new Map(),
    checkedAtByCard: new Map(),
    ...overrides,
  };
}

describe('computeTemplateStats', () => {
  it('master pocket prices its own variant', () => {
    const stats = computeTemplateStats(
      input({
        pockets: [cardPocket('s1', 0, 'a', 'reverse')],
        pricesByCard: new Map([['a', [price('normal', 1.0), price('reverse', 2.0)]]]),
        checkedAtByCard: new Map([['a', CHECKED]]),
      }),
    );
    expect(stats.missing[0]).toMatchObject({
      priceCardId: 'a',
      priceVariant: 'reverse',
      priceUsd: 2.0,
      unpricedReason: null,
    });
    expect(stats.costUsd).toBe(2.0);
  });

  it('complete-set pocket prices the cheapest variant', () => {
    const stats = computeTemplateStats(
      input({
        pockets: [cardPocket('s1', 0, 'a', null)],
        pricesByCard: new Map([['a', [price('holofoil', 4.0), price('normal', 1.0)]]]),
        checkedAtByCard: new Map([['a', CHECKED]]),
      }),
    );
    expect(stats.missing[0]).toMatchObject({ priceVariant: 'normal', priceUsd: 1.0 });
  });

  it('picks the first stored variant when the cheapest price ties', () => {
    const stats = computeTemplateStats(
      input({
        pockets: [cardPocket('s1', 0, 'a', null)],
        pricesByCard: new Map([['a', [price('holofoil', 1.0), price('normal', 1.0)]]]),
        checkedAtByCard: new Map([['a', CHECKED]]),
      }),
    );
    expect(stats.missing[0].priceVariant).toBe('holofoil');
  });

  it('counts owned pockets but leaves them out of missing, and percent uses completionPercent', () => {
    const stats = computeTemplateStats(
      input({
        pockets: [
          cardPocket('s1', 0, 'a', 'normal'),
          cardPocket('s2', 1, 'b', 'normal'),
          cardPocket('s3', 2, 'c', 'normal'),
        ],
        owned: ownedLookupFrom([{ cardId: 'a', variant: 'normal' }]),
      }),
    );
    expect(stats.countedPockets).toBe(3);
    expect(stats.ownedPockets).toBe(1);
    expect(stats.percent).toBe(33);
    expect(stats.missing.map((m) => m.slotId)).toEqual(['s2', 's3']);
  });

  it('dex pocket without a chase card is noChase', () => {
    const stats = computeTemplateStats(input({ pockets: [dexPocket('s1', 0, 25, null)] }));
    expect(stats.missing[0]).toMatchObject({
      priceCardId: null,
      priceVariant: null,
      priceUsd: null,
      unpricedReason: 'noChase',
    });
  });

  it('dex pocket with a chase card uses its cheapest price', () => {
    const stats = computeTemplateStats(
      input({
        pockets: [dexPocket('s1', 0, 25, 'chase')],
        pricesByCard: new Map([['chase', [price('holofoil', 9.0), price('normal', 3.0)]]]),
        checkedAtByCard: new Map([['chase', CHECKED]]),
      }),
    );
    expect(stats.missing[0]).toMatchObject({
      priceCardId: 'chase',
      priceVariant: 'normal',
      priceUsd: 3.0,
    });
  });

  it('owned species is not missing', () => {
    const stats = computeTemplateStats(
      input({
        pockets: [dexPocket('s1', 0, 25, 'chase')],
        shownCardId: new Map([['s1', 'base-25']]),
      }),
    );
    expect(stats.ownedPockets).toBe(1);
    expect(stats.missing).toEqual([]);
  });

  it('never-checked card is notLoaded; checked with no price is noPrice', () => {
    const stats = computeTemplateStats(
      input({
        pockets: [cardPocket('s1', 0, 'a', 'normal'), cardPocket('s2', 1, 'b', 'normal')],
        checkedAtByCard: new Map([
          ['a', null],
          ['b', CHECKED],
        ]),
      }),
    );
    expect(stats.missing[0].unpricedReason).toBe('notLoaded');
    expect(stats.missing[1].unpricedReason).toBe('noPrice');
    expect(stats.missing[0].priceUsd).toBeNull();
  });

  it('treats a card absent from checkedAtByCard as notLoaded', () => {
    const stats = computeTemplateStats(input({ pockets: [cardPocket('s1', 0, 'a', null)] }));
    expect(stats.missing[0].unpricedReason).toBe('notLoaded');
  });

  it('out-of-scope and none pockets are not counted', () => {
    const stats = computeTemplateStats(
      input({
        pockets: [
          cardPocket('s1', 0, 'a', 'normal'),
          cardPocket('s2', 1, 'b', 'normal'),
          pocket('s3', 2, {}),
        ],
        outOfScope: new Set(['s2']),
      }),
    );
    expect(stats.countedPockets).toBe(1);
    expect(stats.missing.map((m) => m.slotId)).toEqual(['s1']);
  });

  it('empty binder gives 0 / 0, 0%, cost 0, no date', () => {
    expect(computeTemplateStats(input({}))).toEqual({
      countedPockets: 0,
      ownedPockets: 0,
      percent: 0,
      missing: [],
      costUsd: 0,
      pricedMissing: 0,
      oldestPriceAt: null,
    });
  });

  it('cost sums priced missing only; pricedMissing counts them; oldestPriceAt is the oldest used', () => {
    const old = new Date('2026-12-01T00:00:00Z');
    const recent = new Date('2026-12-12T00:00:00Z');
    const ancient = new Date('2026-01-01T00:00:00Z');
    const stats = computeTemplateStats(
      input({
        pockets: [
          cardPocket('s1', 0, 'a', 'normal'),
          cardPocket('s2', 1, 'b', 'normal'),
          cardPocket('s3', 2, 'c', 'normal'),
          cardPocket('s4', 3, 'd', 'normal'),
        ],
        owned: ownedLookupFrom([{ cardId: 'd', variant: 'normal' }]),
        pricesByCard: new Map([
          ['a', [price('normal', 1.5, old)]],
          ['b', [price('normal', 2.25, recent)]],
          // d is owned, so its older price must not influence oldestPriceAt.
          ['d', [price('normal', 5, ancient)]],
        ]),
        checkedAtByCard: new Map([
          ['a', CHECKED],
          ['b', CHECKED],
          ['c', CHECKED],
        ]),
      }),
    );
    expect(stats.costUsd).toBe(3.75);
    expect(stats.pricedMissing).toBe(2);
    expect(stats.oldestPriceAt).toEqual(old);
  });
});

describe('priceTargetIds', () => {
  it('dedupes and keeps binder order, and skips noChase pockets', () => {
    const stats = computeTemplateStats(
      input({
        pockets: [
          cardPocket('s1', 0, 'b', 'normal'),
          dexPocket('s2', 1, 25, null),
          cardPocket('s3', 2, 'a', 'normal'),
          cardPocket('s4', 3, 'b', 'reverse'),
        ],
      }),
    );
    expect(priceTargetIds(stats)).toEqual(['b', 'a']);
  });
});
