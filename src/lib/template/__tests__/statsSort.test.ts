import { defaultStatsSortKey, sortStatsItems, STATS_SORT_LABELS } from '../statsSort';
import type { StatsSortItem } from '../statsSort';

const item = (id: string, partial: Partial<StatsSortItem>): StatsSortItem & { id: string } => ({
  id,
  priceUsd: null,
  setReleaseDate: '2023-03-31',
  setId: 'sv1',
  number: '1',
  dexNumber: null,
  name: id,
  ...partial,
});
const read = (i: StatsSortItem & { id: string }): StatsSortItem => i;
const order = (items: (StatsSortItem & { id: string })[], key: Parameters<typeof sortStatsItems>[1]) =>
  sortStatsItems(items, key, read).map((i) => i.id);

describe('sortStatsItems', () => {
  it('orders by set release, set id, then collector number (the default)', () => {
    const items = [
      item('new-1', { setReleaseDate: '2024-01-01', setId: 'sv5', number: '1' }),
      item('old-10', { number: '10' }),
      item('old-2', { number: '2' }),
      item('undated', { setReleaseDate: '', setId: 'promo' }),
    ];
    expect(order(items, 'set-number')).toEqual(['old-2', 'old-10', 'new-1', 'undated']);
  });

  it('puts unpriced cards last in both price sorts and falls back to set + number on ties', () => {
    const items = [
      item('none', { priceUsd: null, number: '1' }),
      item('cheap', { priceUsd: 1, number: '3' }),
      item('dear', { priceUsd: 9, number: '2' }),
      item('tie-b', { priceUsd: 1, number: '5' }),
    ];
    expect(order(items, 'price-desc')).toEqual(['dear', 'cheap', 'tie-b', 'none']);
    expect(order(items, 'price-asc')).toEqual(['cheap', 'tie-b', 'dear', 'none']);
  });

  it('orders by Pokédex number with unknown numbers last', () => {
    const items = [
      item('none', { number: '1' }),
      item('pika', { dexNumber: 25, number: '3' }),
      item('bulba', { dexNumber: 1, number: '2' }),
    ];
    expect(order(items, 'pokedex')).toEqual(['bulba', 'pika', 'none']);
  });

  // Listed out of order, with the unknown values between the known ones.
  const mixed = [
    item('none-c', { setReleaseDate: '2024-01-01', setId: 'sv5', number: '1' }),
    item('dear', { priceUsd: 9, dexNumber: 150, number: '40' }),
    item('none-b', { number: '10' }),
    item('free', { priceUsd: 0, dexNumber: 1, number: '50' }),
    item('none-a', { number: '2' }),
    item('mid', { priceUsd: 4, dexNumber: 25, number: '60' }),
  ];

  it.each([
    ['price-asc', ['free', 'mid', 'dear']],
    ['price-desc', ['dear', 'mid', 'free']],
    ['pokedex', ['free', 'mid', 'dear']],
  ] as const)('%s: rows with no value come last, in set + number order', (key, known) => {
    const expected = [...known, 'none-a', 'none-b', 'none-c'];
    expect(order(mixed, key)).toEqual(expected);
    expect(order([...mixed].reverse(), key)).toEqual(expected);
  });

  it.each(['price-asc', 'price-desc', 'pokedex'] as const)(
    '%s: rows equal in value, set and number stay in the order given',
    (key) => {
      const twins = [item('second', {}), item('first', {})];
      expect(order(twins, key)).toEqual(['second', 'first']);
    },
  );

  it('orders by print date newest first with undated sets last', () => {
    const items = [
      item('old', { setReleaseDate: '2010-01-01', setId: 'a' }),
      item('undated', { setReleaseDate: '', setId: 'b' }),
      item('new', { setReleaseDate: '2025-01-01', setId: 'c' }),
    ];
    expect(order(items, 'print-date')).toEqual(['new', 'old', 'undated']);
  });

  it('orders by name ignoring case and accents, ties by set + number', () => {
    const items = [
      item('b', { name: 'Zubat', number: '9' }),
      item('a', { name: 'Éevee', number: '2' }),
      item('c', { name: 'eevee', number: '1' }),
    ];
    expect(order(items, 'name')).toEqual(['c', 'a', 'b']);
  });

  it('does not mutate its input and handles an empty list', () => {
    const items = [item('b', { number: '2' }), item('a', { number: '1' })];
    sortStatsItems(items, 'set-number', read);
    expect(items.map((i) => i.id)).toEqual(['b', 'a']);
    expect(sortStatsItems([], 'name', read)).toEqual([]);
  });

  it('lists the six choices with the spec labels', () => {
    expect(STATS_SORT_LABELS.map(([, label]) => label)).toEqual([
      'Set + number',
      'Price high to low',
      'Price low to high',
      'Pokédex number',
      'Print date (newest first)',
      'Name',
    ]);
  });
});

describe('defaultStatsSortKey', () => {
  it('sorts Pokédex-scope templates by Pokédex number', () => {
    expect(defaultStatsSortKey('pokedex')).toBe('pokedex');
  });

  it.each(['set', 'artist', null] as const)('keeps set + number for %s', (scopeType) => {
    expect(defaultStatsSortKey(scopeType)).toBe('set-number');
  });
});
