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
