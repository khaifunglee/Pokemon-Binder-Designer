import { MAX_BODY_LENGTH, MAX_TITLE_LENGTH, TOUR_PAGES, type TourVisual } from '../tourPages';

const page = (key: string) => {
  const found = TOUR_PAGES.find((p) => p.key === key);
  if (!found) throw new Error(`missing tour page ${key}`);
  return found;
};

describe('TOUR_PAGES', () => {
  test('has 13 unique pages, welcome first and settings last', () => {
    expect(TOUR_PAGES).toHaveLength(13);
    expect(new Set(TOUR_PAGES.map((p) => p.key)).size).toBe(13);
    expect(TOUR_PAGES[0].key).toBe('welcome');
    expect(TOUR_PAGES[12].key).toBe('settings');
  });

  test('titles and bodies are non-empty and within the length caps', () => {
    for (const p of TOUR_PAGES) {
      expect(p.icon.length).toBeGreaterThan(0);
      expect(p.title.length).toBeGreaterThan(0);
      expect(p.title.length).toBeLessThanOrEqual(MAX_TITLE_LENGTH);
      expect(p.body.length).toBeGreaterThan(0);
      expect(p.body.length).toBeLessThanOrEqual(MAX_BODY_LENGTH);
    }
  });

  test('explains the must-explain points', () => {
    const body = (key: string) => page(key).body.toLowerCase();
    expect(body('checklists')).toContain('long-press');
    expect(body('checklists')).toContain('add variant');
    expect(body('import')).toContain('checklist');
    expect(body('import')).toContain('owned');
    expect(body('addCard')).toContain('long-press');
    expect(body('addCard')).toContain('variant');
    // The picker only chooses between existing variants (backlog #47).
    expect(body('addCard')).not.toContain('add variant');
    expect(body('colourGroups')).toContain('colour group');
    expect(body('stats')).toContain('template');
    expect(body('stats')).toContain('collection');
    expect(() => page('mirrorCapture')).not.toThrow();
    expect(() => page('physicalResort')).not.toThrow();
  });

  test('maps pages to visuals', () => {
    const expected: Record<string, TourVisual> = {
      binderKinds: 'binderKinds',
      checklists: 'checklist',
      addCard: 'addCard',
      stackVariants: 'stackVariants',
      pageTools: 'pageTools',
      colourGroups: 'colourGroups',
      stats: 'stats',
      physicalResort: 'moveList',
    };
    for (const p of TOUR_PAGES) {
      expect(p.visual).toBe(expected[p.key] ?? 'none');
    }
  });
});
