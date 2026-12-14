import { ownedLookupFrom, type TemplatePocket } from '../ownership';
import {
  dexPlaceholderText,
  pocketTapAction,
  templatePocketView,
  toggleToastText,
  visiblePageIndexes,
  type PocketViewContext,
} from '../pocketView';

function pocket(overrides: Partial<TemplatePocket>): TemplatePocket {
  return {
    slotId: 's1',
    ordinal: 0,
    key: { kind: 'none' },
    chaseCardId: null,
    seenCardId: null,
    ...overrides,
  };
}

function context(overrides: Partial<PocketViewContext> = {}): PocketViewContext {
  return {
    owned: ownedLookupFrom([]),
    dexShownCardId: new Map(),
    outOfScope: new Set(),
    speciesNameByDex: new Map([[25, 'Pikachu']]),
    ...overrides,
  };
}

describe('dexPlaceholderText', () => {
  it('pads the dex number to three digits and adds the species name', () => {
    expect(dexPlaceholderText(25, 'Pikachu')).toBe('#025 Pikachu');
  });

  it('keeps four-digit dex numbers as they are', () => {
    expect(dexPlaceholderText(1025, 'Pecharunt')).toBe('#1025 Pecharunt');
  });

  it('shows only the number when the species name is unknown', () => {
    expect(dexPlaceholderText(7, undefined)).toBe('#007');
  });
});

describe('templatePocketView', () => {
  it('renders a none pocket as plain empty, never out of scope', () => {
    const view = templatePocketView(
      pocket({ key: { kind: 'none' } }),
      context({ outOfScope: new Set(['s1']) }),
    );
    expect(view).toEqual({
      slotId: 's1',
      filled: false,
      outOfScope: false,
      imageCardId: null,
      variant: null,
      placeholderText: null,
    });
  });

  it('shows a missing card pocket with its own card image', () => {
    const view = templatePocketView(
      pocket({ key: { kind: 'card', cardId: 'a', variant: null } }),
      context(),
    );
    expect(view.filled).toBe(false);
    expect(view.imageCardId).toBe('a');
  });

  it('fills a complete-set pocket when any variant is owned', () => {
    const view = templatePocketView(
      pocket({ key: { kind: 'card', cardId: 'a', variant: null } }),
      context({ owned: ownedLookupFrom([{ cardId: 'a', variant: 'reverseHolofoil' }]) }),
    );
    expect(view.filled).toBe(true);
  });

  it('fills a master pocket only for its own variant and carries the variant', () => {
    const p = pocket({ key: { kind: 'card', cardId: 'a', variant: 'holofoil' } });
    const ownedOther = context({ owned: ownedLookupFrom([{ cardId: 'a', variant: 'normal' }]) });
    const ownedSame = context({ owned: ownedLookupFrom([{ cardId: 'a', variant: 'holofoil' }]) });
    expect(templatePocketView(p, ownedOther).filled).toBe(false);
    expect(templatePocketView(p, ownedSame).filled).toBe(true);
    expect(templatePocketView(p, ownedSame).variant).toBe('holofoil');
  });

  it('marks a card pocket out of scope when its slot is in the set', () => {
    const view = templatePocketView(
      pocket({ key: { kind: 'card', cardId: 'a', variant: null } }),
      context({ outOfScope: new Set(['s1']) }),
    );
    expect(view.outOfScope).toBe(true);
  });

  it('fills a dex pocket with the shown card from the template state', () => {
    const view = templatePocketView(
      pocket({ key: { kind: 'dex', dex: 25 }, chaseCardId: 'chase' }),
      context({ dexShownCardId: new Map([['s1', 'owned-25']]) }),
    );
    expect(view).toMatchObject({ filled: true, imageCardId: 'owned-25', placeholderText: null });
  });

  it('shows the chase card on a missing dex pocket', () => {
    const view = templatePocketView(
      pocket({ key: { kind: 'dex', dex: 25 }, chaseCardId: 'chase' }),
      context({ dexShownCardId: new Map([['s1', null]]) }),
    );
    expect(view).toMatchObject({ filled: false, imageCardId: 'chase', placeholderText: null });
  });

  it('shows the dex placeholder on a missing dex pocket without a chase card', () => {
    const view = templatePocketView(pocket({ key: { kind: 'dex', dex: 25 } }), context());
    expect(view).toMatchObject({
      filled: false,
      imageCardId: null,
      placeholderText: '#025 Pikachu',
    });
  });
});

describe('pocketTapAction', () => {
  it('does nothing on a none pocket', () => {
    expect(pocketTapAction({ kind: 'none' }, [])).toEqual({ kind: 'none' });
  });

  it('opens the species cards on a dex pocket', () => {
    expect(pocketTapAction({ kind: 'dex', dex: 25 }, [])).toEqual({ kind: 'species' });
  });

  it('toggles the pocket variant on a master pocket even when the card has several', () => {
    expect(
      pocketTapAction({ kind: 'card', cardId: 'a', variant: 'holofoil' }, ['normal', 'holofoil']),
    ).toEqual({ kind: 'toggle', cardId: 'a', variant: 'holofoil' });
  });

  it('toggles the only variant of a complete-set card', () => {
    expect(pocketTapAction({ kind: 'card', cardId: 'a', variant: null }, ['holofoil'])).toEqual({
      kind: 'toggle',
      cardId: 'a',
      variant: 'holofoil',
    });
  });

  it('falls back to normal for a card with no variant data', () => {
    expect(pocketTapAction({ kind: 'card', cardId: 'a', variant: null }, [])).toEqual({
      kind: 'toggle',
      cardId: 'a',
      variant: 'normal',
    });
  });

  it('asks which variant for a complete-set card with several', () => {
    expect(
      pocketTapAction({ kind: 'card', cardId: 'a', variant: null }, ['normal', 'reverseHolofoil']),
    ).toEqual({ kind: 'menu', cardId: 'a', variants: ['normal', 'reverseHolofoil'] });
  });
});

describe('toggleToastText', () => {
  it('says marked owned or removed', () => {
    expect(toggleToastText('Pikachu', true)).toBe('Pikachu marked owned');
    expect(toggleToastText('Pikachu', false)).toBe('Pikachu removed');
  });
});

describe('visiblePageIndexes', () => {
  it('covers the current page and its neighbours', () => {
    expect(visiblePageIndexes(5, 10)).toEqual([4, 5, 6]);
  });

  it('clamps at both ends', () => {
    expect(visiblePageIndexes(0, 10)).toEqual([0, 1]);
    expect(visiblePageIndexes(9, 10)).toEqual([8, 9]);
    expect(visiblePageIndexes(0, 1)).toEqual([0]);
  });

  it('is empty for a binder with no pages', () => {
    expect(visiblePageIndexes(0, 0)).toEqual([]);
  });

  it('clamps a current page past the end', () => {
    expect(visiblePageIndexes(12, 3)).toEqual([1, 2]);
  });
});
