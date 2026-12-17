import {
  BACKUP_FORMAT,
  USER_SETTING_KEYS,
  type BackupData,
  type BackupFile,
  type BackupReason,
  type BackupSet,
  type RawRow,
} from "./format";

export interface RawExport {
  binders: RawRow[];
  pages: RawRow[];
  slots: RawRow[];
  collection: RawRow[];
  manualVariants: { card_id: string; manual_variants: string[] }[];
  colourOverrides: { card_id: string; colour_override: string }[];
  settings: RawRow[]; // app_settings rows {key, value}
  cardSets: { card_id: string; set_id: string; set_name: string }[]; // for referenced cards
}

/**
 * Every card id the backup refers to, so each gets a set entry and a missing card can be named
 * by its set on restore. Raw rows, since an older schema may lack seen_card_id.
 */
export function referencedCardIds(
  slots: readonly RawRow[],
  collection: readonly RawRow[],
  manualVariants: RawExport["manualVariants"],
  colourOverrides: RawExport["colourOverrides"] = [],
): Set<string> {
  const referenced = new Set<string>();
  for (const row of slots) {
    if (typeof row.card_id === "string") referenced.add(row.card_id);
    if (typeof row.seen_card_id === "string") referenced.add(row.seen_card_id);
  }
  for (const row of collection) {
    if (typeof row.card_id === "string") referenced.add(row.card_id);
  }
  for (const row of manualVariants) referenced.add(row.card_id);
  for (const row of colourOverrides) referenced.add(row.card_id);
  return referenced;
}

export function summarize(data: BackupData): {
  binders: number;
  cards: number;
} {
  const ownedCardIds = new Set(data.collection.map((row) => row.card_id));
  return { binders: data.binders.length, cards: ownedCardIds.size };
}

function groupSets(cardSets: RawExport["cardSets"]): BackupSet[] {
  const byId = new Map<string, { name: string; cardIds: Set<string> }>();
  for (const { card_id, set_id, set_name } of cardSets) {
    const entry = byId.get(set_id) ?? {
      name: set_name,
      cardIds: new Set<string>(),
    };
    entry.cardIds.add(card_id);
    byId.set(set_id, entry);
  }
  return [...byId.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([id, { name, cardIds }]) => ({ id, name, cardIds: [...cardIds] }));
}

export function buildBackup(
  raw: RawExport,
  meta: {
    schemaVersion: number;
    reason: BackupReason;
    now: Date;
    appVersion: string;
  },
): BackupFile {
  // Allowlist, not blocklist: sync bookkeeping keys must never travel in a backup.
  const settings: Record<string, string> = {};
  for (const row of raw.settings) {
    const key = row.key;
    if (
      typeof key === "string" &&
      (USER_SETTING_KEYS as readonly string[]).includes(key)
    ) {
      settings[key] = String(row.value);
    }
  }
  const data: BackupData = {
    binders: raw.binders,
    pages: raw.pages,
    slots: raw.slots,
    collection: raw.collection,
    manualVariants: raw.manualVariants,
    colourOverrides: raw.colourOverrides,
    settings,
  };
  return {
    format: BACKUP_FORMAT,
    schemaVersion: meta.schemaVersion,
    createdAt: meta.now.toISOString(),
    reason: meta.reason,
    appVersion: meta.appVersion,
    summary: summarize(data),
    sets: groupSets(raw.cardSets),
    data,
  };
}
