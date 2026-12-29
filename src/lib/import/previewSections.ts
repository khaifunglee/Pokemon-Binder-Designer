import type { ImportProblem, ImportResolution, MatchedImportRow } from './types';

export type PreviewRow =
  | { kind: 'problem'; key: string; problem: ImportProblem }
  | { kind: 'warning'; key: string; match: MatchedImportRow }
  | { kind: 'match'; key: string; match: MatchedImportRow };

export interface PreviewSection {
  title: string;
  data: PreviewRow[];
}

/** The import preview's list, as sections so it can be virtualised. */
export function previewSections({ matched, problems }: ImportResolution): PreviewSection[] {
  const problemRows: PreviewRow[] = problems.map((problem) => ({
    kind: 'problem',
    key: `p-${problem.line}`,
    problem,
  }));
  const warningRows: PreviewRow[] = matched
    .filter((match) => match.variantWarning !== null)
    .map((match) => ({ kind: 'warning', key: `w-${match.row.line}-${match.cardId}`, match }));
  const matchRows: PreviewRow[] = matched.map((match) => ({
    kind: 'match',
    key: `m-${match.row.line}-${match.cardId}`,
    match,
  }));
  return [
    ...(problemRows.length > 0 ? [{ title: "Won't be imported", data: problemRows }] : []),
    ...(warningRows.length > 0
      ? [{ title: 'Imported with a different variant', data: warningRows }]
      : []),
    { title: 'Will be imported', data: matchRows },
  ];
}
