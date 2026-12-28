import type { Drawing } from '../data/types.ts';
import {
  nextRevision,
  normalizeKey,
  type QueuedDrawingFile,
} from './bulkDrawingParser.ts';

export type MatchedDrawingRow = QueuedDrawingFile & {
  replaceDrawingId: string | null;
  replacesRevision: string | null;
  duplicateInBatch: boolean;
  sameRevision: boolean;
};

function sheetKey(value: string | null | undefined): string {
  return normalizeKey(value);
}

function titleKey(value: string | null | undefined): string {
  return normalizeKey(value);
}

function identityKey(title: string, sheetNumber: string): string {
  return `${titleKey(title)}::${sheetKey(sheetNumber)}`;
}

/**
 * Match a queued PDF to a current drawing.
 * Sheet number wins when both sides have one. Otherwise title + sheet (blank matches blank).
 */
export function matchCurrentDrawing(
  row: { title: string; sheetNumber: string },
  current: Drawing[]
): Drawing | null {
  const live = current.filter((drawing) => drawing.is_current);
  const sheet = sheetKey(row.sheetNumber);
  const title = titleKey(row.title);
  if (sheet) {
    const bySheet = live.filter((drawing) => sheetKey(drawing.sheet_number) === sheet);
    if (bySheet.length === 1) return bySheet[0] ?? null;
    if (bySheet.length > 1) {
      const titled = bySheet.filter((drawing) => titleKey(drawing.title) === title);
      return titled.length === 1 ? (titled[0] ?? null) : null;
    }
  }
  const byTitle = live.filter(
    (drawing) => titleKey(drawing.title) === title && sheetKey(drawing.sheet_number) === sheet
  );
  return byTitle.length === 1 ? (byTitle[0] ?? null) : null;
}

export function duplicateBatchKeys(rows: { title: string; sheetNumber: string }[]): Set<string> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = identityKey(row.title, row.sheetNumber);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return new Set([...counts.entries()].filter(([, count]) => count > 1).map(([key]) => key));
}

export function matchQueuedDrawings(rows: QueuedDrawingFile[], current: Drawing[]): MatchedDrawingRow[] {
  const duplicates = duplicateBatchKeys(rows);
  return rows.map((row) => {
    const matched = matchCurrentDrawing(row, current);
    let revision = row.revision.trim();
    let sameRevision = false;
    if (matched && revision && normalizeKey(matched.revision) === normalizeKey(revision)) {
      sameRevision = true;
      revision = nextRevision(matched.revision);
    }
    return {
      ...row,
      revision,
      replaceDrawingId: matched?.id ?? null,
      replacesRevision: matched?.revision ?? null,
      duplicateInBatch: duplicates.has(identityKey(row.title, row.sheetNumber)),
      sameRevision,
    };
  });
}

export function batchHasBlockingIssues(rows: MatchedDrawingRow[]): string | null {
  if (rows.length === 0) return 'Add at least one PDF.';
  if (rows.some((row) => row.duplicateInBatch)) {
    return 'Two files in this batch have the same title. Remove or rename one.';
  }
  if (rows.some((row) => !row.title.trim() || !row.revision.trim())) {
    return 'Every drawing needs a title and a revision.';
  }
  return null;
}
