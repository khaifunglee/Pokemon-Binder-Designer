import { buildPreview } from '../preview';
import type { OrganizePlan, PocketContents } from '../organize';

const card = (id: string): PocketContents => ({ cardId: id, variant: null, condition: null });

function makePlan(overrides: Partial<OrganizePlan>): OrganizePlan {
  return {
    binderId: 'b1',
    strategy: 'rarity',
    groupOrder: null,
    fingerprint: 'fp',
    slotsPerPage: 4,
    pagesToAdd: 0,
    current: [],
    target: [],
    targetSource: [],
    groups: [],
    movedCount: 0,
    pendingColourCount: 0,
    ...overrides,
  };
}

describe('buildPreview summary', () => {
  it('says nothing moves when target equals current', () => {
    const same = [card('a'), card('b'), null, null];
    const { summary } = buildPreview(makePlan({ current: same, target: same }));
    expect(summary).toBe('Nothing moves');
  });

  it('uses the singular for one move', () => {
    const plan = makePlan({
      current: [card('a'), card('b'), null, null],
      target: [card('a'), card('c'), null, null],
    });
    expect(buildPreview(plan).summary).toBe('1 card moves');
  });

  it('counts moved pockets and appends added pages', () => {
    const plan = makePlan({
      pagesToAdd: 2,
      current: [card('a'), card('b'), null, null],
      target: [card('b'), card('a'), null, null, card('c'), null, null, null, null, null, null, null],
    });
    expect(buildPreview(plan).summary).toBe('3 cards move · adds 2 pages');
  });

  it('uses the singular for one added page', () => {
    const plan = makePlan({
      pagesToAdd: 1,
      current: [card('a'), null, null, null],
      target: [card('a'), null, null, null, null, null, null, null],
    });
    expect(buildPreview(plan).summary).toBe('Nothing moves · adds 1 page');
  });

  it('treats a changed variant as a move', () => {
    const plan = makePlan({
      current: [{ cardId: 'a', variant: 'holo', condition: null }, null, null, null],
      target: [{ cardId: 'a', variant: 'normal', condition: null }, null, null, null],
    });
    expect(buildPreview(plan).summary).toBe('1 card moves');
  });

  it('does not count a pocket that becomes empty', () => {
    const plan = makePlan({
      current: [card('a'), card('b'), null, null],
      target: [card('a'), null, null, null],
    });
    expect(buildPreview(plan).summary).toBe('Nothing moves');
  });
});

describe('buildPreview pages', () => {
  it('flags moved pockets and takes before from current', () => {
    const current = [card('a'), card('b'), null, null];
    const target = [card('a'), card('c'), null, null];
    const { sections } = buildPreview(makePlan({ current, target }));
    expect(sections).toHaveLength(1);
    const page = sections[0].pages[0];
    expect(page.pageNumber).toBe(1);
    expect(page.before).toEqual(current);
    expect(page.after.map((p) => p.moved)).toEqual([false, true, false, false]);
    expect(page.after[1].contents).toEqual(card('c'));
  });

  it('gives an added page an all-null before of slotsPerPage length', () => {
    const plan = makePlan({
      pagesToAdd: 1,
      current: [card('a'), null, null, null],
      target: [card('a'), null, null, null, card('b'), null, null, null],
    });
    const added = buildPreview(plan).sections[0].pages[1];
    expect(added.pageNumber).toBe(2);
    expect(added.before).toEqual([null, null, null, null]);
    expect(added.after[0].moved).toBe(true);
  });

  it('puts all pages of an ungrouped sort in one unlabelled section', () => {
    const t = [card('a'), card('b'), card('c'), card('d'), card('e'), null, null, null];
    const { sections } = buildPreview(makePlan({ current: t, target: t }));
    expect(sections).toHaveLength(1);
    expect(sections[0]).toMatchObject({ key: null, label: '' });
    expect(sections[0].pages).toHaveLength(2);
  });

  it('returns one empty section for a zero-pocket plan', () => {
    const out = buildPreview(makePlan({}));
    expect(out.sections).toEqual([{ key: null, label: '', pages: [] }]);
    expect(out.summary).toBe('Nothing moves');
  });
});

describe('buildPreview grouped sections', () => {
  const grouped = (target: (PocketContents | null)[], groups: OrganizePlan['groups']) =>
    makePlan({
      groupOrder: groups.map((g) => g.key),
      current: target,
      target,
      groups,
    });

  it('splits sections at the page break between groups', () => {
    // red: 5 cards (pages 1-2, padded), blue: 2 cards (page 3).
    const target = [
      card('r1'), card('r2'), card('r3'), card('r4'),
      card('r5'), null, null, null,
      card('b1'), card('b2'), null, null,
    ];
    const { sections } = buildPreview(
      grouped(target, [
        { key: 'red', start: 0, end: 8 },
        { key: 'blue', start: 8, end: 10 },
      ]),
    );
    expect(sections.map((s) => [s.key, s.label, s.pages.length])).toEqual([
      ['red', 'Red · 2 pages', 2],
      ['blue', 'Blue · 1 page', 1],
    ]);
    expect(sections[1].pages[0].pageNumber).toBe(3);
    expect(sections[0].pages.every((p) => p.groupKey === 'red')).toBe(true);
  });

  it('assigns a page to the group of its first filled pocket despite padding nulls', () => {
    const target = [card('r1'), null, null, null];
    const [section] = buildPreview(grouped(target, [{ key: 'red', start: 0, end: 4 }])).sections;
    expect(section.key).toBe('red');
    expect(section.label).toBe('Red · 1 page');
  });

  it('labels a page with no filled pocket as Empty in a grouped sort', () => {
    const target = [card('r1'), null, null, null, null, null, null, null];
    const { sections } = buildPreview(grouped(target, [{ key: 'red', start: 0, end: 4 }]));
    expect(sections.map((s) => [s.key, s.label])).toEqual([
      ['red', 'Red · 1 page'],
      [null, 'Empty · 1 page'],
    ]);
  });

  it('shows Empty · 1 page for a grouped empty binder with one empty page', () => {
    const plan = makePlan({
      groupOrder: ['red', 'blue'],
      current: [null, null, null, null],
      target: [null, null, null, null],
    });
    expect(buildPreview(plan).sections).toEqual([
      expect.objectContaining({ key: null, label: 'Empty · 1 page' }),
    ]);
  });

  it('falls back to the raw key when a label is missing', () => {
    const target = [card('x'), null, null, null];
    const { sections } = buildPreview(grouped(target, [{ key: 'mystery', start: 0, end: 4 }]));
    expect(sections[0].label).toBe('mystery · 1 page');
  });
});
