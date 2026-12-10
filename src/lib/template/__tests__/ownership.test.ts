import {
  desiredCardId,
  ownedLookupFrom,
  pendingEntries,
  pendingEntryText,
  type TemplatePocket,
} from '../ownership';
import type { SpeciesIndex } from '../species';

const species: SpeciesIndex = {
  nameByDex: new Map([[25, 'Pikachu']]),
  cardIdsByDex: new Map([[25, ['base-25', 'neo-25', 'new-25']]]),
};

function pocket(overrides: Partial<TemplatePocket>): TemplatePocket {
  return {
    slotId: 's',
    ordinal: 0,
    key: { kind: 'none' },
    chaseCardId: null,
    seenCardId: null,
    ...overrides,
  };
}

const dexPocket = (overrides: Partial<TemplatePocket> = {}) =>
  pocket({ key: { kind: 'dex', dex: 25 }, ...overrides });

describe('desiredCardId', () => {
  it('does not fill a master pocket owned only in another variant', () => {
    const owned = ownedLookupFrom([{ cardId: 'a', variant: 'normal' }]);
    const p = pocket({ key: { kind: 'card', cardId: 'a', variant: 'holo' } });
    expect(desiredCardId(p, owned, species)).toBeNull();
  });

  it('fills a master pocket when the exact variant is owned', () => {
    const owned = ownedLookupFrom([{ cardId: 'a', variant: 'holo' }]);
    const p = pocket({ key: { kind: 'card', cardId: 'a', variant: 'holo' } });
    expect(desiredCardId(p, owned, species)).toBe('a');
  });

  it('fills a complete pocket when owned in any variant', () => {
    const owned = ownedLookupFrom([{ cardId: 'a', variant: 'reverse' }]);
    const p = pocket({ key: { kind: 'card', cardId: 'a', variant: null } });
    expect(desiredCardId(p, owned, species)).toBe('a');
  });

  it('returns null for a none pocket', () => {
    const owned = ownedLookupFrom([{ cardId: 'a', variant: 'normal' }]);
    expect(desiredCardId(pocket({}), owned, species)).toBeNull();
  });

  it('prefers an owned chase card over the seen card', () => {
    const owned = ownedLookupFrom([
      { cardId: 'new-25', variant: 'holo' },
      { cardId: 'neo-25', variant: 'normal' },
    ]);
    const p = dexPocket({ chaseCardId: 'new-25', seenCardId: 'neo-25' });
    expect(desiredCardId(p, owned, species)).toBe('new-25');
  });

  it('keeps the seen card even when an earlier print is owned', () => {
    const owned = ownedLookupFrom([
      { cardId: 'base-25', variant: 'normal' },
      { cardId: 'new-25', variant: 'normal' },
    ]);
    const p = dexPocket({ seenCardId: 'new-25' });
    expect(desiredCardId(p, owned, species)).toBe('new-25');
  });

  it('falls back to the earliest owned card when the seen card is gone', () => {
    const owned = ownedLookupFrom([
      { cardId: 'neo-25', variant: 'normal' },
      { cardId: 'new-25', variant: 'normal' },
    ]);
    const p = dexPocket({ seenCardId: 'base-25' });
    expect(desiredCardId(p, owned, species)).toBe('neo-25');
  });

  it('ignores a seen card that is no longer in the species', () => {
    const owned = ownedLookupFrom([
      { cardId: 'other', variant: 'normal' },
      { cardId: 'neo-25', variant: 'normal' },
    ]);
    const p = dexPocket({ seenCardId: 'other' });
    expect(desiredCardId(p, owned, species)).toBe('neo-25');
  });

  it('returns null when nothing of the species is owned', () => {
    expect(desiredCardId(dexPocket(), ownedLookupFrom([]), species)).toBeNull();
  });
});

describe('pendingEntries', () => {
  it('is empty when every seen card equals the desired card', () => {
    const owned = ownedLookupFrom([{ cardId: 'neo-25', variant: 'normal' }]);
    expect(pendingEntries([dexPocket({ seenCardId: 'neo-25' })], owned, species)).toEqual([]);
  });

  it('reports putIn for a newly owned card', () => {
    const owned = ownedLookupFrom([{ cardId: 'neo-25', variant: 'normal' }]);
    const entries = pendingEntries([dexPocket({ slotId: 'x', ordinal: 4 })], owned, species);
    expect(entries).toEqual([{ kind: 'putIn', slotId: 'x', ordinal: 4, cardId: 'neo-25' }]);
    expect(pendingEntryText(entries[0], () => 'Pikachu', 9)).toBe('Put Pikachu in page 1, pocket 5');
  });

  it('reports takeOut when the seen card is no longer owned', () => {
    const entries = pendingEntries(
      [dexPocket({ slotId: 'x', ordinal: 0, seenCardId: 'neo-25' })],
      ownedLookupFrom([]),
      species,
    );
    expect(entries).toEqual([{ kind: 'takeOut', slotId: 'x', ordinal: 0, cardId: 'neo-25' }]);
    expect(pendingEntryText(entries[0], () => 'Pikachu', 9)).toBe(
      'Take Pikachu out of page 1, pocket 1',
    );
  });

  it('reports a chase swap when the chase card becomes owned', () => {
    const owned = ownedLookupFrom([
      { cardId: 'neo-25', variant: 'normal' },
      { cardId: 'new-25', variant: 'normal' },
    ]);
    const entries = pendingEntries(
      [dexPocket({ slotId: 'x', ordinal: 1, chaseCardId: 'new-25', seenCardId: 'neo-25' })],
      owned,
      species,
    );
    expect(entries).toEqual([
      { kind: 'swap', slotId: 'x', ordinal: 1, cardId: 'new-25', previousCardId: 'neo-25', isChase: true },
    ]);
    const names: Record<string, string> = { 'new-25': 'Chase', 'neo-25': 'Old' };
    expect(pendingEntryText(entries[0], (id) => names[id], 9)).toBe(
      'Swap in your chase card Chase at page 1, pocket 2',
    );
  });

  it('reports a plain swap when the seen card is gone but another is owned', () => {
    const owned = ownedLookupFrom([{ cardId: 'new-25', variant: 'normal' }]);
    const entries = pendingEntries([dexPocket({ seenCardId: 'neo-25' })], owned, species);
    expect(entries[0]).toMatchObject({ kind: 'swap', isChase: false, cardId: 'new-25' });
    const names: Record<string, string> = { 'new-25': 'New', 'neo-25': 'Old' };
    expect(pendingEntryText(entries[0], (id) => names[id], 9)).toBe(
      'Swap Old for New at page 1, pocket 1',
    );
  });

  it('takes out the seen card of a none pocket and sorts by ordinal', () => {
    const entries = pendingEntries(
      [
        pocket({ slotId: 'b', ordinal: 5, seenCardId: 'z' }),
        pocket({ slotId: 'a', ordinal: 2, seenCardId: 'y' }),
      ],
      ownedLookupFrom([]),
      species,
    );
    expect(entries.map((e) => [e.slotId, e.kind])).toEqual([
      ['a', 'takeOut'],
      ['b', 'takeOut'],
    ]);
  });
});
