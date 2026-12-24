import { previewSections } from '../previewSections';
import type { ImportResolution, MatchedImportRow } from '../types';

const matched = (line: number, warning: boolean): MatchedImportRow => ({
  row: {
    line,
    name: 'Pikachu',
    setCode: null,
    setName: 'Base',
    number: '58',
    quantity: 1,
    variantHint: null,
    variantRaw: null,
    condition: null,
  },
  cardId: 'base1-58',
  cardName: 'Pikachu',
  setId: 'base1',
  variant: 'normal',
  variantWarning: warning ? { requested: 'Gold' } : null,
});

const problem = { line: 9, detail: 'set not recognized: "x"' };

const titles = (resolution: ImportResolution) =>
  previewSections(resolution).map((section) => [section.title, section.data.length]);

describe('previewSections', () => {
  it('lists problems, then variant warnings, then what will be imported', () => {
    const resolution = { matched: [matched(2, false), matched(3, true)], problems: [problem] };
    expect(titles(resolution)).toEqual([
      ["Won't be imported", 1],
      ['Imported with a different variant', 1],
      ['Will be imported', 2],
    ]);
  });

  it('leaves out empty problem and warning sections but keeps the import heading', () => {
    expect(titles({ matched: [], problems: [] })).toEqual([['Will be imported', 0]]);
  });

  it('gives every row its own key', () => {
    const resolution = { matched: [matched(2, true), matched(3, true)], problems: [problem] };
    const keys = previewSections(resolution).flatMap((s) => s.data.map((row) => row.key));
    expect(new Set(keys).size).toBe(keys.length);
  });
});
