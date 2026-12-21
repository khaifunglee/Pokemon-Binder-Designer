import type { BinderRow } from '../../../db/schema';
import { binderSubtitle, listForHome, summaryLine } from '../homeList';

function binder(partial: Partial<BinderRow> & { id: string }): BinderRow {
  return {
    name: partial.id,
    layout: '3x3',
    kind: 'collection',
    templateScope: null,
    sortStrategy: 'custom',
    groupOrder: null,
    visualTheme: null,
    variantStacking: false,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...partial,
  } as BinderRow;
}

const binders = [
  binder({ id: 'a', name: 'Kanto', kind: 'collection', createdAt: new Date(100), updatedAt: new Date(500) }),
  binder({ id: 'b', name: 'élan Set', kind: 'template', createdAt: new Date(300), updatedAt: new Date(200) }),
  binder({ id: 'c', name: 'Johto', kind: 'template', createdAt: new Date(200), updatedAt: new Date(900) }),
];
const ids = (list: BinderRow[]) => list.map((b) => b.id);
const base = { filter: 'all', sort: 'modified', query: '' } as const;

describe('listForHome', () => {
  it('sorts by last modified, newest first', () => {
    expect(ids(listForHome(binders, base))).toEqual(['c', 'a', 'b']);
  });

  it('sorts by date created, newest first', () => {
    expect(ids(listForHome(binders, { ...base, sort: 'created' }))).toEqual(['b', 'c', 'a']);
  });

  it('sorts by name A to Z, ignoring case and accents', () => {
    expect(ids(listForHome(binders, { ...base, sort: 'name' }))).toEqual(['b', 'c', 'a']);
  });

  it('filters by kind', () => {
    expect(ids(listForHome(binders, { ...base, filter: 'template' }))).toEqual(['c', 'b']);
    expect(ids(listForHome(binders, { ...base, filter: 'collection' }))).toEqual(['a']);
  });

  it('searches names case- and accent-insensitively', () => {
    expect(ids(listForHome(binders, { ...base, query: 'ELAN' }))).toEqual(['b']);
    expect(ids(listForHome(binders, { ...base, query: '  joh ' }))).toEqual(['c']);
  });

  it('combines filter and search and can match nothing', () => {
    expect(listForHome(binders, { ...base, filter: 'collection', query: 'johto' })).toEqual([]);
  });

  it('treats search text as literal text, not a pattern', () => {
    expect(listForHome(binders, { ...base, query: '%' })).toEqual([]);
  });

  it('keeps a stable order for equal keys and does not mutate the input', () => {
    const same = [binder({ id: 'x', name: 'Same' }), binder({ id: 'y', name: 'Same' })];
    expect(ids(listForHome(same, { ...base, sort: 'name' }))).toEqual(['x', 'y']);
    const copy = [...binders];
    listForHome(binders, base);
    expect(binders).toEqual(copy);
  });

  it('handles no binders', () => {
    expect(listForHome([], base)).toEqual([]);
  });
});

describe('summaryLine', () => {
  it('pluralises', () => {
    expect(summaryLine(0, 0)).toBe('0 binders · 0 cards owned');
    expect(summaryLine(1, 1)).toBe('1 binder · 1 card owned');
    expect(summaryLine(3, 1204)).toBe('3 binders · 1204 cards owned');
  });
});

describe('binderSubtitle', () => {
  it('shows the placed card count on collection binders', () => {
    expect(binderSubtitle('collection', '3x3', 42, 9)).toBe('Collection · 3x3 · 42 cards');
    expect(binderSubtitle('collection', '3x3', 1, 9)).toBe('Collection · 3x3 · 1 card');
    expect(binderSubtitle('collection', '4x3', 0, 12)).toBe('Collection · 4x3 · 0 cards');
  });

  it('keeps pockets per page on template binders', () => {
    expect(binderSubtitle('template', '3x3', 0, 9)).toBe('Template · 3x3 · 9 pockets/page');
  });
});
