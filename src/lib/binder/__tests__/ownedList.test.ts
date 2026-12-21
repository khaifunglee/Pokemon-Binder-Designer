import { ownedBySet, ownedSortItem, ownedValue, type OwnedRow } from '../ownedList';

function row(setId: string, releaseDate: string, number: string, variant = 'normal'): OwnedRow {
  return {
    slotId: `${setId}-${number}-${variant}`,
    cardId: `${setId}-${number}`,
    variant,
    name: `Card ${number}`,
    number,
    setId,
    setName: `Name ${setId}`,
    releaseDate,
    dexNumber: null,
    priceUsd: null,
    priceFetchedAt: null,
  };
}

describe('ownedBySet', () => {
  it('orders sets oldest first, undated last, cards by collector number', () => {
    const rows = [
      row('undated', '', '1'),
      row('new', '2024-05-01', '1'),
      row('old', '1999-01-09', 'TG05'),
      row('old', '1999-01-09', '10'),
      row('old', '1999-01-09', '2'),
    ];

    const sections = ownedBySet(rows);

    expect(sections.map((s) => s.setId)).toEqual(['old', 'new', 'undated']);
    expect(sections[0].setName).toBe('Name old');
    expect(sections[0].data.map((r) => r.number)).toEqual(['2', '10', 'TG05']);
  });

  it('orders variants of one card by variant name', () => {
    const sections = ownedBySet([row('a', '2020-01-01', '1', 'reverse'), row('a', '2020-01-01', '1', 'normal')]);
    expect(sections[0].data.map((r) => r.variant)).toEqual(['normal', 'reverse']);
  });
});

describe('owned list edge cases', () => {
  it('orders plain, suffixed and prefixed collector numbers within a set', () => {
    const rows = ['TG05', 'SV001', '1a', '10', '1', 'TG1', '2'].map((n) => row('s', '2020-01-01', n));
    const order = ['1', '1a', '2', '10', 'SV001', 'TG1', 'TG05'];
    expect(ownedBySet(rows)[0].data.map((r) => r.number)).toEqual(order);
  });

  it('by set keeps undated sets last and orders them by set id', () => {
    const rows = [row('zeta', '', '1'), row('alpha', '', '1'), row('mid', '2010-01-01', '1')];
    expect(ownedBySet(rows).map((s) => s.setId)).toEqual(['mid', 'alpha', 'zeta']);
  });

  it('two sets released the same day are ordered by set id', () => {
    const rows = [row('b-set', '2021-06-01', '1'), row('a-set', '2021-06-01', '2'), row('a-set', '2021-06-01', '1')];
    expect(ownedBySet(rows).map((s) => s.setId)).toEqual(['a-set', 'b-set']);
  });

  it('does not mutate the input rows', () => {
    const rows = [row('b', '2020-01-01', '2'), row('a', '2010-01-01', '1')];
    const snapshot = rows.map((r) => r.slotId);
    ownedBySet(rows);
    expect(rows.map((r) => r.slotId)).toEqual(snapshot);
  });

  it('empty input gives empty output', () => {
    expect(ownedBySet([])).toEqual([]);
  });
});

function priced(priceUsd: number | null, fetchedAt: Date | null, number = '1'): OwnedRow {
  return { ...row('s', '2020-01-01', number), priceUsd, priceFetchedAt: fetchedAt };
}

describe('ownedValue', () => {
  it('sums every priced pocket, duplicates per pocket', () => {
    const at = new Date('2026-12-18');
    const rows = [priced(2.5, at, '1'), priced(2.5, at, '1b'), priced(10, at, '2'), priced(null, null, '3')];
    expect(ownedValue(rows)).toMatchObject({ totalUsd: 15, pricedCount: 3, unpricedCount: 1 });
  });

  it('oldestPriceAt is the oldest fetchedAt among priced rows', () => {
    const rows = [
      priced(1, new Date('2026-12-18'), '1'),
      priced(1, new Date('2026-12-10'), '2'),
      priced(null, null, '3'),
    ];
    expect(ownedValue(rows).oldestPriceAt).toEqual(new Date('2026-12-10'));
  });

  it('empty rows', () => {
    expect(ownedValue([])).toEqual({ totalUsd: 0, pricedCount: 0, unpricedCount: 0, oldestPriceAt: null });
  });
});

describe('ownedSortItem', () => {
  it('maps releaseDate to setReleaseDate and keeps the sort fields', () => {
    const item = ownedSortItem({ ...row('sv1', '2023-03-31', '7'), priceUsd: 3, dexNumber: 25 });
    expect(item).toEqual({
      priceUsd: 3,
      setReleaseDate: '2023-03-31',
      setId: 'sv1',
      number: '7',
      dexNumber: 25,
      name: 'Card 7',
    });
  });
});
