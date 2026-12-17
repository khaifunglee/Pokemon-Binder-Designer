import { buildBackup, referencedCardIds, summarize, type RawExport } from "../build";
import { BACKUP_FORMAT } from "../format";

function rawExport(): RawExport {
  return {
    binders: [{ id: "b1", name: "Main" }],
    pages: [],
    slots: [],
    collection: [
      { card_id: "a-1", variant: "normal", has_spares: 0 },
      { card_id: "a-1", variant: "holofoil", has_spares: 1 },
      { card_id: "b-7", variant: "normal", has_spares: 0 },
    ],
    manualVariants: [{ card_id: "a-1", manual_variants: ["holofoil"] }],
    colourOverrides: [{ card_id: "a-1", colour_override: "blue" }],
    settings: [
      { key: "displayCurrency", value: "EUR" },
      { key: "catalogueOnboardedAt", value: "123" },
      { key: "catalogueRecheckedAt", value: "456" },
    ],
    cardSets: [
      { card_id: "b-7", set_id: "sv02", set_name: "Paldea Evolved" },
      { card_id: "a-1", set_id: "sv01", set_name: "Scarlet & Violet" },
      { card_id: "a-1", set_id: "sv01", set_name: "Scarlet & Violet" },
      { card_id: "a-2", set_id: "sv01", set_name: "Scarlet & Violet" },
    ],
  };
}

const meta = {
  schemaVersion: 8,
  reason: "manual" as const,
  now: new Date("2026-11-25T10:00:00.000Z"),
  appVersion: "1.0.0",
};

describe("referencedCardIds", () => {
  it("collects slot cards, seen cards, owned cards and manual variants", () => {
    const ids = referencedCardIds(
      [
        { card_id: "chase-1", seen_card_id: "seen-1" },
        { card_id: null, seen_card_id: "seen-2" },
        { card_id: null, seen_card_id: null },
      ],
      [{ card_id: "owned-1" }],
      [{ card_id: "manual-1", manual_variants: ["holofoil"] }],
    );
    expect([...ids].sort()).toEqual(["chase-1", "manual-1", "owned-1", "seen-1", "seen-2"]);
  });

  it("works on rows from before seen_card_id existed", () => {
    expect([...referencedCardIds([{ card_id: "a" }], [], [])]).toEqual(["a"]);
  });
});

describe("summarize", () => {
  it("counts distinct owned cards", () => {
    const { data } = buildBackup(rawExport(), meta);
    expect(summarize(data)).toEqual({ binders: 1, cards: 2 });
  });
});

describe("buildBackup", () => {
  it("drops non-allowlisted settings", () => {
    const backup = buildBackup(rawExport(), meta);
    expect(backup.data.settings).toEqual({ displayCurrency: "EUR" });
  });

  it("groups cardSets by set, sorted by id, with deduped card ids", () => {
    const backup = buildBackup(rawExport(), meta);
    expect(backup.sets).toEqual([
      { id: "sv01", name: "Scarlet & Violet", cardIds: ["a-1", "a-2"] },
      { id: "sv02", name: "Paldea Evolved", cardIds: ["b-7"] },
    ]);
  });

  it("fills the envelope from meta", () => {
    const backup = buildBackup(rawExport(), meta);
    expect(backup.format).toBe(BACKUP_FORMAT);
    expect(backup.createdAt).toBe("2026-11-25T10:00:00.000Z");
    expect(backup.schemaVersion).toBe(8);
    expect(backup.reason).toBe("manual");
    expect(backup.appVersion).toBe("1.0.0");
    expect(backup.summary).toEqual({ binders: 1, cards: 2 });
  });
});
