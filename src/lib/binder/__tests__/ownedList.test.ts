import { ownedBySet, ownedNewestFirst, type OwnedRow } from '../ownedList';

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

describe('ownedNewestFirst', () => {
  it('orders newest set first, undated last', () => {
    const rows = [
      row('undated', '', '1'),
      row('old', '1999-01-09', '1'),
      row('new', '2024-05-01', '10'),
      row('new', '2024-05-01', '2'),
    ];

    const ordered = ownedNewestFirst(rows);

    expect(ordered.map((r) => `${r.setId}:${r.number}`)).toEqual(['new:2', 'new:10', 'old:1', 'undated:1']);
  });
});

describe('owned list edge cases', () => {
  it('orders plain, suffixed and prefixed collector numbers within a set', () => {
    const rows = ['TG05', 'SV001', '1a', '10', '1', 'TG1', '2'].map((n) => row('s', '2020-01-01', n));
    const order = ['1', '1a', '2', '10', 'SV001', 'TG1', 'TG05'];
    expect(ownedBySet(rows)[0].data.map((r) => r.number)).toEqual(order);
    expect(ownedNewestFirst(rows).map((r) => r.number)).toEqual(order);
  });

  it('newest first keeps undated sets last and orders them by set id', () => {
    const rows = [row('zeta', '', '1'), row('alpha', '', '1'), row('mid', '2010-01-01', '1')];
    expect(ownedNewestFirst(rows).map((r) => r.setId)).toEqual(['mid', 'alpha', 'zeta']);
  });

  it('by set keeps undated sets last and orders them by set id', () => {
    const rows = [row('zeta', '', '1'), row('alpha', '', '1'), row('mid', '2010-01-01', '1')];
    expect(ownedBySet(rows).map((s) => s.setId)).toEqual(['mid', 'alpha', 'zeta']);
  });

  it('two sets released the same day are ordered by set id in both modes', () => {
    const rows = [row('b-set', '2021-06-01', '1'), row('a-set', '2021-06-01', '2'), row('a-set', '2021-06-01', '1')];
    expect(ownedBySet(rows).map((s) => s.setId)).toEqual(['a-set', 'b-set']);
    expect(ownedNewestFirst(rows).map((r) => `${r.setId}:${r.number}`)).toEqual(['a-set:1', 'a-set:2', 'b-set:1']);
  });

  it('newest first does not interleave cards of two sets', () => {
    const rows = [
      row('old', '2000-01-01', '1'),
      row('new', '2020-01-01', '50'),
      row('old', '2000-01-01', '2'),
      row('new', '2020-01-01', '3'),
    ];
    expect(ownedNewestFirst(rows).map((r) => `${r.setId}:${r.number}`)).toEqual([
      'new:3',
      'new:50',
      'old:1',
      'old:2',
    ]);
  });

  it('does not mutate the input rows', () => {
    const rows = [row('b', '2020-01-01', '2'), row('a', '2010-01-01', '1')];
    const snapshot = rows.map((r) => r.slotId);
    ownedNewestFirst(rows);
    ownedBySet(rows);
    expect(rows.map((r) => r.slotId)).toEqual(snapshot);
  });

  it('empty input gives empty output', () => {
    expect(ownedBySet([])).toEqual([]);
    expect(ownedNewestFirst([])).toEqual([]);
  });
});
