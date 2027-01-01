import { displayFolder, displayLevel } from '../data/folders.ts';
import type { Drawing } from '../data/types.ts';
import {
  nextRevision,
  normalizeKey,
  type QueuedDrawingFile,
} from './bulkDrawingParser.ts';

export type MatchScope = {
  folder: string;
  level: string;
};

export type CrossFolderHit = {
  id: string;
  folder: string;
  level: string | null;
  revision: string;
  title: string;
  sheetNumber: string | null;
};

/** Prompt copy for a sheet that already lives in another folder or level. */
export function crossFolderPrompt(hit: CrossFolderHit): string {
  const level = hit.level?.trim() ?? '';
  const place = level ? `${hit.folder}, ${level}` : hit.folder;
  const revision = hit.revision?.trim() ?? '';
  const where = revision ? `${place} (Rev ${revision})` : place;
  return `Also in ${where}, replace that one?`;
}

/** Hide the cross-folder prompt once the row has uploaded, replaced, or is uploading. */
export function showCrossFolderPrompt(row: {
  status?: string;
  crossFolder: CrossFolderHit | null;
  replaceDrawingId: string | null;
}): boolean {
  if (!row.crossFolder || row.replaceDrawingId) return false;
  return row.status == null || row.status === 'ready' || row.status === 'failed';
}

export type MatchedDrawingRow = QueuedDrawingFile & {
  replaceDrawingId: string | null;
  replacesRevision: string | null;
  duplicateInBatch: boolean;
  sameRevision: boolean;
  needsRevision: boolean;
  crossFolder: CrossFolderHit | null;
  crossFolderConfirmed: boolean;
  identityClash: boolean;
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

function inScope(drawing: Drawing, scope: MatchScope): boolean {
  return (
    displayFolder(drawing.folder) === displayFolder(scope.folder) &&
    displayLevel(drawing.level) === displayLevel(scope.level)
  );
}

function findMatch(row: { title: string; sheetNumber: string }, pool: Drawing[]): Drawing | null {
  const sheet = sheetKey(row.sheetNumber);
  const title = titleKey(row.title);
  if (sheet) {
    const bySheet = pool.filter((drawing) => sheetKey(drawing.sheet_number) === sheet);
    if (bySheet.length === 1) return bySheet[0] ?? null;
    if (bySheet.length > 1) {
      const titled = bySheet.filter((drawing) => titleKey(drawing.title) === title);
      return titled.length === 1 ? (titled[0] ?? null) : null;
    }
  }
  const byTitle = pool.filter(
    (drawing) => titleKey(drawing.title) === title && sheetKey(drawing.sheet_number) === sheet
  );
  return byTitle.length === 1 ? (byTitle[0] ?? null) : null;
}

/**
 * Match a queued PDF to a current drawing in the chosen folder and level only.
 * A same sheet number in another folder is offered, never auto-replaced.
 */
export function matchCurrentDrawing(
  row: { title: string; sheetNumber: string },
  current: Drawing[],
  scope: MatchScope
): { inScope: Drawing | null; crossFolder: Drawing | null } {
  const live = current.filter((drawing) => drawing.is_current);
  const scoped = live.filter((drawing) => inScope(drawing, scope));
  const outside = live.filter((drawing) => !inScope(drawing, scope));
  return {
    inScope: findMatch(row, scoped),
    crossFolder: findMatch(row, outside),
  };
}

export function duplicateBatchKeys(rows: { title: string; sheetNumber: string }[]): Set<string> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = identityKey(row.title, row.sheetNumber);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return new Set([...counts.entries()].filter(([, count]) => count > 1).map(([key]) => key));
}

export function identityClashWithCurrent(
  row: { title: string; sheetNumber: string },
  current: Drawing[],
  replaceDrawingId: string | null
): boolean {
  const title = titleKey(row.title);
  const sheet = sheetKey(row.sheetNumber);
  return current.some(
    (drawing) =>
      drawing.is_current &&
      drawing.id !== replaceDrawingId &&
      titleKey(drawing.title) === title &&
      sheetKey(drawing.sheet_number) === sheet
  );
}

/** The id passed to replace_drawing. Out-of-scope sheets stay unselected until tapped. */
export function replaceIdForUpload(row: MatchedDrawingRow): string | null {
  if (row.replaceDrawingId) return row.replaceDrawingId;
  if (row.crossFolderConfirmed && row.crossFolder) return row.crossFolder.id;
  return null;
}

export function matchQueuedDrawings(
  rows: QueuedDrawingFile[],
  current: Drawing[],
  scope: MatchScope,
  confirmed: Record<string, string> = {}
): MatchedDrawingRow[] {
  const duplicates = duplicateBatchKeys(rows);
  return rows.map((row) => {
    const matched = matchCurrentDrawing(row, current, scope);
    let revision = row.revision.trim();
    let sameRevision = false;
    const target = matched.inScope;
    if (target && revision && normalizeKey(target.revision) === normalizeKey(revision)) {
      sameRevision = true;
      revision = nextRevision(target.revision);
    }
    const cross = matched.crossFolder;
    const crossFolderConfirmed = Boolean(cross && confirmed[row.id] === cross.id);
    const replaceDrawingId = target?.id ?? (crossFolderConfirmed && cross ? cross.id : null);
    return {
      ...row,
      revision,
      replaceDrawingId: target?.id ?? null,
      replacesRevision: target?.revision ?? null,
      duplicateInBatch: duplicates.has(identityKey(row.title, row.sheetNumber)),
      sameRevision,
      needsRevision: !revision,
      crossFolder: cross
        ? {
            id: cross.id,
            folder: displayFolder(cross.folder),
            level: displayLevel(cross.level),
            revision: cross.revision,
            title: cross.title,
            sheetNumber: cross.sheet_number,
          }
        : null,
      crossFolderConfirmed,
      identityClash: identityClashWithCurrent(row, current, replaceDrawingId),
    };
  });
}

export function batchHasBlockingIssues(rows: MatchedDrawingRow[]): string | null {
  if (rows.length === 0) return 'Add at least one PDF.';
  if (rows.some((row) => row.duplicateInBatch)) {
    return 'Two files in this batch have the same title. Remove or rename one.';
  }
  if (rows.some((row) => !row.title.trim())) {
    return 'Every drawing needs a title.';
  }
  if (rows.some((row) => row.needsRevision || !row.revision.trim())) {
    return 'Every drawing needs a revision.';
  }
  if (rows.some((row) => row.identityClash)) {
    return 'A drawing with that title and sheet is already current. Replace it or change the title.';
  }
  return null;
}
