import { missingCardsMessage, partitionForCatalogue } from "../missing";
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
        quantity: 2,
        condition: "NM",
      },
      {
        id: "s2",
        pageId: "p1",
        slotIndex: 1,
        cardId: "gone-1",
        variant: "holofoil",
        quantity: 3,
        condition: "LP",
      },
    ],
    collection: [
      { cardId: "known-1", variant: "normal", quantityOwned: 1 },
      { cardId: "gone-1", variant: "holofoil", quantityOwned: 1 },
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
      quantity: 1,
      condition: null,
    });
  });

  it("drops collection and manual rows of unknown cards and reports them", () => {
    const { restore, missing } = partitionForCatalogue(restoreData(), known);
    expect(restore.collection).toEqual([
      { cardId: "known-1", variant: "normal", quantityOwned: 1 },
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
