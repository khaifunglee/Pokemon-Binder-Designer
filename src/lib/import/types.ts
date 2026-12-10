export type ImportFormat = 'tcgplayer' | 'pkmnbindr' | 'collectr' | 'generic';

/** One CSV line normalized to our vocabulary, before card resolution. */
export interface ImportRow {
  /** 1-based line number in the source file (header = 1). */
  line: number;
  name: string | null;
  /** Set code as printed by the source (e.g. "SVI", "sv1"). */
  setCode: string | null;
  setName: string | null;
  /** Collector number, normalized: "025/198" → "025". */
  number: string | null;
  quantity: number;
  /** Canonical variant key (KNOWN_VARIANTS) when recognizable. */
  variantHint: string | null;
  /** The file's variant text, trimmed; null when the cell is empty. */
  variantRaw: string | null;
  condition: string | null;
}

/** Why a line was not imported as a card. */
export type SkipKind =
  | 'bad-quantity'
  | 'zero-quantity'
  | 'no-identity'
  | 'japanese'
  | 'sealed'
  | 'not-pokemon';

export interface ParsedImport {
  format: ImportFormat;
  rows: ImportRow[];
  /** Lines skipped with a reason (bad quantity, no identifying fields…). */
  skipped: { line: number; kind: SkipKind; reason: string }[];
}

/** The file's own variant text, kept so the preview can say what was not found. */
export interface VariantWarning {
  requested: string;
}

export interface MatchedImportRow {
  row: ImportRow;
  cardId: string;
  cardName: string;
  setId: string;
  variant: string;
  /** Set when the file's variant is not one this card has; the card still matched. */
  variantWarning: VariantWarning | null;
}

export interface ImportProblem {
  line: number;
  detail: string;
}

export interface ImportResolution {
  matched: MatchedImportRow[];
  problems: ImportProblem[];
}
