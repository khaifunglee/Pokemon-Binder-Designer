import { GROUP_LABELS } from './groupKeys';
import type { OrganizePlan, PocketContents } from './organize';

/**
 * Pure model behind the Preview screen: the "after" pages grouped under headings,
 * each page's "before" for the Before / After toggle, and the summary line.
 */

export interface PreviewPocket {
  contents: PocketContents | null;
  /** True when the pocket holds a card that differs from what the pocket holds today. */
  moved: boolean;
}

export interface PreviewPage {
  /** 1-based. */
  pageNumber: number;
  /** Group of the page's first filled pocket; null for ungrouped sorts and empty pages. */
  groupKey: string | null;
  after: PreviewPocket[];
  /** Today's pockets; all null for a page the re-sort adds, so both views share a grid. */
  before: (PocketContents | null)[];
}

export interface PreviewSection {
  key: string | null;
  label: string;
  pages: PreviewPage[];
}

function sameContents(a: PocketContents | null, b: PocketContents | null): boolean {
  if (a === null || b === null) return a === b;
  return a.cardId === b.cardId && a.variant === b.variant && a.condition === b.condition;
}

function pluralise(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

function buildSummary(movedPockets: number, pagesToAdd: number): string {
  const moves =
    movedPockets === 0
      ? 'Nothing moves'
      : movedPockets === 1
        ? '1 card moves'
        : `${movedPockets} cards move`;
  return pagesToAdd > 0 ? `${moves} · adds ${pluralise(pagesToAdd, 'page', 'pages')}` : moves;
}

export function buildPreview(plan: OrganizePlan): { sections: PreviewSection[]; summary: string } {
  const { slotsPerPage, current, target, groups } = plan;
  // groupOrder is set for every grouped sort, even when an empty binder yields no spans.
  const isGrouped = plan.groupOrder !== null || groups.length > 0;
  const totalPages = slotsPerPage > 0 ? Math.ceil(target.length / slotsPerPage) : 0;

  const pages: PreviewPage[] = [];
  let movedPockets = 0;

  for (let pageIndex = 0; pageIndex < totalPages; pageIndex++) {
    const first = pageIndex * slotsPerPage;
    const after: PreviewPocket[] = [];
    let firstFilledOrdinal: number | null = null;

    for (let ordinal = first; ordinal < first + slotsPerPage; ordinal++) {
      const contents = target[ordinal] ?? null;
      // Pockets past `current` hold nothing today, so a card there always counts as moved.
      const moved = contents !== null && !sameContents(contents, current[ordinal] ?? null);
      if (moved) movedPockets++;
      if (contents !== null && firstFilledOrdinal === null) firstFilledOrdinal = ordinal;
      after.push({ contents, moved });
    }

    let groupKey: string | null = null;
    if (isGrouped && firstFilledOrdinal !== null) {
      const ordinal = firstFilledOrdinal;
      groupKey = groups.find((g) => g.start <= ordinal && ordinal < g.end)?.key ?? null;
    }

    const existsToday = first + slotsPerPage <= current.length;
    const before = existsToday
      ? current.slice(first, first + slotsPerPage)
      : new Array<PocketContents | null>(slotsPerPage).fill(null);

    pages.push({ pageNumber: pageIndex + 1, groupKey, after, before });
  }

  const summary = buildSummary(movedPockets, plan.pagesToAdd);

  if (!isGrouped) {
    return { sections: [{ key: null, label: '', pages }], summary };
  }

  const sections: PreviewSection[] = [];
  for (const page of pages) {
    const last = sections[sections.length - 1];
    if (last && last.key === page.groupKey) last.pages.push(page);
    else sections.push({ key: page.groupKey, label: '', pages: [page] });
  }
  for (const section of sections) {
    const name = section.key === null ? 'Empty' : (GROUP_LABELS[section.key] ?? section.key);
    section.label = `${name} · ${pluralise(section.pages.length, 'page', 'pages')}`;
  }
  // A grouped plan always shows at least one section, mirroring the ungrouped case.
  if (sections.length === 0) sections.push({ key: null, label: '', pages: [] });
  return { sections, summary };
}

/** The line under the preview summary while cards still lack a colour reading; null when none do. */
export function pendingColourNote(count: number, running: boolean): string | null {
  if (count <= 0) return null;
  const noun = count === 1 ? 'card' : 'cards';
  return running ? `Working out colours for ${count} ${noun}…` : `${count} ${noun} not sorted yet`;
}
