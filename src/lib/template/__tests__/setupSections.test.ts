import type { CardRow } from '../../../db/schema';
import type { TemplatePocket } from '../ownership';
import { buildSetupSections } from '../setupSections';

function cardPocket(slotId: string, cardId: string, variant: string | null = null): TemplatePocket {
  return {
    slotId,
    ordinal: 0,
    key: { kind: 'card', cardId, variant },
    chaseCardId: null,
    seenCardId: null,
  };
}

function card(id: string, setId: string): CardRow {
  return { id, setId } as CardRow;
}

const sets = new Map([
  ['new', { name: 'New Set', releaseDate: '2024/01/01' }],
  ['old', { name: 'Old Set', releaseDate: '2001/01/01' }],
  ['undated', { name: 'Undated Set', releaseDate: '' }],
]);

describe('buildSetupSections', () => {
  it('returns no sections for no pockets', () => {
    expect(buildSetupSections([], new Map(), sets)).toEqual([]);
  });

  it('groups pockets by set, oldest release first, keeping pocket order inside a set', () => {
    const cards = new Map([
      ['n1', card('n1', 'new')],
      ['o1', card('o1', 'old')],
      ['o2', card('o2', 'old')],
    ]);
    const sections = buildSetupSections(
      [cardPocket('s1', 'n1'), cardPocket('s2', 'o1'), cardPocket('s3', 'o2', 'holo')],
      cards,
      sets,
    );
    expect(sections.map((section) => section.title)).toEqual(['Old Set', 'New Set']);
    expect(sections[0].data).toEqual([
      { slotId: 's2', card: cards.get('o1'), variant: null },
      { slotId: 's3', card: cards.get('o2'), variant: 'holo' },
    ]);
  });

  it('puts unknown release dates last and breaks date ties by title', () => {
    const tied = new Map(sets).set('tied', { name: 'Alpha Set', releaseDate: '2024/01/01' });
    const cards = new Map([
      ['u', card('u', 'undated')],
      ['n', card('n', 'new')],
      ['t', card('t', 'tied')],
    ]);
    const sections = buildSetupSections(
      [cardPocket('s1', 'u'), cardPocket('s2', 'n'), cardPocket('s3', 't')],
      cards,
      tied,
    );
    expect(sections.map((section) => section.title)).toEqual(['Alpha Set', 'New Set', 'Undated Set']);

    const undatedLast = buildSetupSections(
      [cardPocket('s2', 'n'), cardPocket('s1', 'u')],
      cards,
      tied,
    );
    expect(undatedLast.map((section) => section.title)).toEqual(['New Set', 'Undated Set']);
  });

  it('skips non-card pockets and cards that failed to load, and falls back to the set id', () => {
    const cards = new Map([['x', card('x', 'mystery')]]);
    const sections = buildSetupSections(
      [
        { ...cardPocket('s1', 'x') },
        cardPocket('s2', 'missing'),
        { ...cardPocket('s3', 'x'), key: { kind: 'dex', dex: 25 } },
        { ...cardPocket('s4', 'x'), key: { kind: 'none' } },
      ],
      cards,
      sets,
    );
    expect(sections).toHaveLength(1);
    expect(sections[0].title).toBe('mystery');
    expect(sections[0].data.map((entry) => entry.slotId)).toEqual(['s1']);
  });
});
