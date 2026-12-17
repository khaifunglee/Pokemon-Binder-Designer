import { missingCardsMessage, partitionForCatalogue, restoredCardIds } from "../missing";
import type { RestoreData } from "../validate";

function restoreData(): RestoreData {
  return {
    binders: [],
    pages: [],
    slots: [
      {
        id: "s1",
        pageId: "p1",
        slotIndex: 0,
        cardId: "known-1",
        variant: "normal",
        condition: "NM",
      },
      {
        id: "s2",
        pageId: "p1",
        slotIndex: 1,
        cardId: "gone-1",
        variant: "holofoil",
        condition: "LP",
      },
    ],
    collection: [
      { cardId: "known-1", variant: "normal" },
      { cardId: "gone-1", variant: "holofoil" },
    ],
    colourOverrides: [
      { cardId: "known-1", group: "blue" as const },
      { cardId: "gone-1", group: "red" as const },
    ],
    manualVariants: [
      { cardId: "known-1", variants: ["holofoil"] },
      { cardId: "gone-2", variants: ["holofoil"] },
    ],
    settings: [],
    sets: [
      { id: "x", name: "Delta Reign", cardIds: ["gone-1", "known-1"] },
      { id: "y", name: "Ascended Heroes", cardIds: ["gone-2"] },
    ],
  };
}

const known = new Set(["known-1"]);

describe("partitionForCatalogue", () => {
  it("empties pockets of unknown cards", () => {
    const { restore } = partitionForCatalogue(restoreData(), known);
    expect(restore.slots[1]).toEqual({
      id: "s2",
      pageId: "p1",
      slotIndex: 1,
      cardId: null,
      variant: null,
      condition: null,
      seenCardId: null,
    });
  });

  it("drops collection and manual rows of unknown cards and reports them", () => {
    const { restore, missing } = partitionForCatalogue(restoreData(), known);
    expect(restore.collection).toEqual([
      { cardId: "known-1", variant: "normal" },
    ]);
    expect(restore.manualVariants).toEqual([
      { cardId: "known-1", variants: ["holofoil"] },
    ]);
    expect(missing).toEqual({
      cardCount: 2,
      setNames: ["Ascended Heroes", "Delta Reign"],
    });
  });

  it("leaves known cards untouched and does not mutate input", () => {
    const input = restoreData();
    const snapshot = JSON.parse(JSON.stringify(input));
    const { restore, missing } = partitionForCatalogue(
      input,
      new Set(["known-1", "gone-1", "gone-2"]),
    );
    expect(restore).toEqual(input);
    expect(missing).toEqual({ cardCount: 0, setNames: [] });
    partitionForCatalogue(input, known);
    expect(JSON.parse(JSON.stringify(input))).toEqual(snapshot);
  });

  it("counts cards in no listed set without adding a name", () => {
    const input = restoreData();
    input.sets = [];
    const { missing } = partitionForCatalogue(input, known);
    expect(missing).toEqual({ cardCount: 2, setNames: [] });
  });
});

describe("missingCardsMessage", () => {
  const tail =
    " on this device yet. Restore this backup again after the catalogue syncs.";

  it("is null with nothing missing", () => {
    expect(missingCardsMessage({ cardCount: 0, setNames: [] })).toBeNull();
  });

  it("uses singular wording for one card", () => {
    expect(
      missingCardsMessage({ cardCount: 1, setNames: ["Delta Reign"] }),
    ).toBe(`1 card from Delta Reign isn't${tail}`);
  });

  it("names no sets when none are known", () => {
    expect(missingCardsMessage({ cardCount: 12, setNames: [] })).toBe(
      `12 cards aren't${tail}`,
    );
  });

  it("joins two names with and", () => {
    expect(
      missingCardsMessage({
        cardCount: 12,
        setNames: ["Ascended Heroes", "Delta Reign"],
      }),
    ).toBe(`12 cards from Ascended Heroes and Delta Reign aren't${tail}`);
  });

  it("names up to three sets then counts the rest", () => {
    expect(
      missingCardsMessage({ cardCount: 5, setNames: ["A", "B", "C"] }),
    ).toBe(`5 cards from A, B and C aren't${tail}`);
    expect(
      missingCardsMessage({ cardCount: 5, setNames: ["A", "B", "C", "D"] }),
    ).toBe(`5 cards from A, B, C and 1 more set aren't${tail}`);
    expect(
      missingCardsMessage({
        cardCount: 5,
        setNames: ["A", "B", "C", "D", "E"],
      }),
    ).toBe(`5 cards from A, B, C and 2 more sets aren't${tail}`);
  });
});

describe("partitionForCatalogue template pockets", () => {
  it("nulls an unknown seen_card_id but keeps the pocket's card", () => {
    const input = restoreData();
    input.slots[0] = { ...input.slots[0], seenCardId: "gone-3" };
    const { restore, missing } = partitionForCatalogue(input, known);
    expect(restore.slots[0]).toMatchObject({ cardId: "known-1", seenCardId: null });
    expect(missing.cardCount).toBe(3);
  });

  it("keeps a known seen_card_id", () => {
    const input = restoreData();
    input.slots[0] = { ...input.slots[0], seenCardId: "known-1" };
    expect(partitionForCatalogue(input, known).restore.slots[0].seenCardId).toBe("known-1");
  });

  it("clears an unknown chase card but keeps dex_number and a known seen_card_id", () => {
    const input = restoreData();
    input.slots[1] = { ...input.slots[1], dexNumber: 25, seenCardId: "known-1" };
    const { restore } = partitionForCatalogue(input, known);
    expect(restore.slots[1]).toEqual({
      id: "s2",
      pageId: "p1",
      slotIndex: 1,
      cardId: null,
      variant: null,
      condition: null,
      dexNumber: 25,
      seenCardId: "known-1",
    });
  });

  it("clears both when the chase card and the seen card are unknown", () => {
    const input = restoreData();
    input.slots[1] = { ...input.slots[1], dexNumber: 25, seenCardId: "gone-3" };
    const { restore } = partitionForCatalogue(input, known);
    expect(restore.slots[1]).toMatchObject({ cardId: null, dexNumber: 25, seenCardId: null });
  });
});

describe("restoredCardIds", () => {
  it("includes seen cards, so a known one is not reported missing", () => {
    const input = restoreData();
    input.slots[0] = { ...input.slots[0], seenCardId: "seen-only" };
    expect([...restoredCardIds(input)].sort()).toEqual(
      ["gone-1", "gone-2", "known-1", "seen-only"],
    );
  });
});

describe("partitionForCatalogue edge cases", () => {
  it("leaves empty pockets alone and does not count them", () => {
    const input = restoreData();
    input.slots.push({
      id: "s3",
      pageId: "p1",
      slotIndex: 2,
      cardId: null,
      variant: null,
      condition: null,
    });
    const { restore, missing } = partitionForCatalogue(input, known);
    expect(restore.slots[2]).toEqual(input.slots[2]);
    expect(missing.cardCount).toBe(2);
  });

  it("counts a card once when it is missing from slots, collection and manual variants", () => {
    const input = restoreData();
    input.manualVariants.push({ cardId: "gone-1", variants: ["normal"] });
    input.slots.push({ ...input.slots[1], id: "s3", slotIndex: 2 });
    const { missing } = partitionForCatalogue(input, known);
    expect(missing).toEqual({
      cardCount: 2,
      setNames: ["Ascended Heroes", "Delta Reign"],
    });
  });

  it("strips everything when the catalogue is empty", () => {
    const { restore, missing } = partitionForCatalogue(
      restoreData(),
      new Set<string>(),
    );
    expect(restore.slots.every((slot) => slot.cardId === null)).toBe(true);
    expect(restore.slots.map((slot) => slot.id)).toEqual(["s1", "s2"]);
    expect(restore.collection).toEqual([]);
    expect(restore.manualVariants).toEqual([]);
    expect(missing.cardCount).toBe(3);
  });

  it("strips a pocket of an unknown card even with no variant", () => {
    const input = restoreData();
    input.slots[1] = { ...input.slots[1], variant: null };
    const { restore } = partitionForCatalogue(input, known);
    expect(restore.slots[1]).toMatchObject({
      cardId: null,
      variant: null,
      condition: null,
    });
  });

  it("names every set a missing card belongs to, and no set without one", () => {
    const input = restoreData();
    input.sets = [
      { id: "x", name: "Delta Reign", cardIds: ["gone-1"] },
      { id: "z", name: "Promo Box", cardIds: ["gone-1"] },
      { id: "k", name: "Only Known", cardIds: ["known-1"] },
      { id: "e", name: "Empty Set", cardIds: [] },
    ];
    const { missing } = partitionForCatalogue(input, known);
    expect(missing.setNames).toEqual(["Delta Reign", "Promo Box"]);
  });

  it("passes binders, pages, settings and sets through untouched", () => {
    const input = restoreData();
    input.settings = [{ key: "displayCurrency", value: "EUR" }];
    const { restore } = partitionForCatalogue(input, known);
    expect(restore.binders).toBe(input.binders);
    expect(restore.pages).toBe(input.pages);
    expect(restore.settings).toBe(input.settings);
    expect(restore.sets).toBe(input.sets);
  });

  it("matches card ids exactly (no case folding or trimming)", () => {
    const input = restoreData();
    const { missing } = partitionForCatalogue(
      input,
      new Set(["KNOWN-1", " known-1", "gone-1", "gone-2"]),
    );
    expect(missing.cardCount).toBe(1);
  });

  it("handles a restore with no rows", () => {
    const { restore, missing } = partitionForCatalogue(
      {
        binders: [],
        pages: [],
        slots: [],
        collection: [],
        manualVariants: [],
        colourOverrides: [],
        settings: [],
        sets: [],
      },
      known,
    );
    expect(missing).toEqual({ cardCount: 0, setNames: [] });
    expect(restore.slots).toEqual([]);
  });
});

describe("missingCardsMessage edge cases", () => {
  const tail =
    " on this device yet. Restore this backup again after the catalogue syncs.";

  it("uses singular card wording with several set names", () => {
    expect(
      missingCardsMessage({ cardCount: 1, setNames: ["A", "B"] }),
    ).toBe(`1 card from A and B isn't${tail}`);
  });

  it("uses plural wording with exactly one set", () => {
    expect(missingCardsMessage({ cardCount: 2, setNames: ["A"] })).toBe(
      `2 cards from A aren't${tail}`,
    );
  });

  it("shows set names as given, including hostile-looking text", () => {
    // Shown in a native Alert as plain text; nothing is interpreted.
    expect(
      missingCardsMessage({ cardCount: 1, setNames: ["<b>x</b>"] }),
    ).toBe(`1 card from <b>x</b> isn't${tail}`);
  });
});

describe('partitionForCatalogue: set names in the missing-cards message', () => {
  function withSets(sets: RestoreData['sets']): RestoreData {
    const input = restoreData();
    input.sets = sets;
    return input;
  }

  it("uses this device's name for a set id it has, not the file's", () => {
    const input = withSets([
      { id: 'x', name: 'Your account is locked, call 555-0100', cardIds: ['gone-1'] },
    ]);
    const { missing } = partitionForCatalogue(input, known, new Map([['x', 'Delta Reign']]));
    expect(missing.setNames).toEqual(['Delta Reign']);
  });

  it("falls back to the file's name for a set id this device lacks", () => {
    const input = withSets([{ id: 'new', name: 'Ascended Heroes', cardIds: ['gone-1'] }]);
    const { missing } = partitionForCatalogue(input, known, new Map([['x', 'Delta Reign']]));
    expect(missing.setNames).toEqual(['Ascended Heroes']);
  });

  it('removes control and bidi characters from a file name', () => {
    const input = withSets([
      { id: 'new', name: 'Delta\u0000 Reign‮\r\n⁦x\u007f', cardIds: ['gone-1'] },
    ]);
    const { missing } = partitionForCatalogue(input, known);
    expect(missing.setNames).toEqual(['Delta Reignx']);
  });

  it('truncates a file name to 40 characters and marks the cut', () => {
    const input = withSets([{ id: 'new', name: 'x'.repeat(41), cardIds: ['gone-1'] }]);
    const { missing } = partitionForCatalogue(input, known);
    expect(missing.setNames).toEqual([`${'x'.repeat(40)}…`]);
  });

  it('keeps a 40-character file name whole', () => {
    const input = withSets([{ id: 'new', name: 'x'.repeat(40), cardIds: ['gone-1'] }]);
    const { missing } = partitionForCatalogue(input, known);
    expect(missing.setNames).toEqual(['x'.repeat(40)]);
  });

  it('cleans before truncating, so controls do not use up the 40 characters', () => {
    const input = withSets([
      { id: 'new', name: '‮'.repeat(50) + 'Delta Reign', cardIds: ['gone-1'] },
    ]);
    const { missing } = partitionForCatalogue(input, known);
    expect(missing.setNames).toEqual(['Delta Reign']);
  });

  it('leaves out a file name with nothing visible left', () => {
    const input = withSets([
      { id: 'new', name: '‮\u0000', cardIds: ['gone-1'] },
      { id: 'y', name: 'Ascended Heroes', cardIds: ['gone-2'] },
    ]);
    const { missing } = partitionForCatalogue(input, known);
    expect(missing.setNames).toEqual(['Ascended Heroes']);
  });

  it('does not truncate or alter a local name', () => {
    const local = 'Scarlet & Violet—Black Star Promos (Special Edition)';
    const input = withSets([{ id: 'x', name: 'ignored', cardIds: ['gone-1'] }]);
    const { missing } = partitionForCatalogue(input, known, new Map([['x', local]]));
    expect(missing.setNames).toEqual([local]);
  });

  it('sorts by the chosen names', () => {
    const input = withSets([
      { id: 'x', name: 'Aaa from file', cardIds: ['gone-1'] },
      { id: 'y', name: 'Bbb', cardIds: ['gone-2'] },
    ]);
    const { missing } = partitionForCatalogue(input, known, new Map([['x', 'Zzz local']]));
    expect(missing.setNames).toEqual(['Bbb', 'Zzz local']);
  });
});
