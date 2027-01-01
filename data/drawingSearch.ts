import { displayFolder, displayLevel } from './folders.ts';
import type { Drawing } from './types.ts';

export const SEARCH_RESULT_CAP = 50;

export type DrawingSearchHit = {
  drawing: Drawing;
  line: string;
};

function wordsOf(query: string): string[] {
  return query
    .trim()
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter((word) => word.length > 0);
}

function haystack(drawing: Drawing): string {
  const revision = drawing.revision?.trim() ?? '';
  return [drawing.title, drawing.sheet_number ?? '', revision, displayLevel(drawing.level) ?? '']
    .join(' ')
    .toLocaleLowerCase();
}

function isRevWord(word: string): boolean {
  return word === 'rev' || word === 'revision';
}

/** Current sheets only. Every word must appear as a substring. "rev d" matches revision D only. */
export function drawingMatchesQuery(drawing: Drawing, query: string): boolean {
  if (!drawing.is_current) return false;
  const words = wordsOf(query);
  if (words.length === 0) return false;
  const text = haystack(drawing);
  const revision = (drawing.revision ?? '').trim().toLocaleLowerCase();
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index] ?? '';
    if (isRevWord(word)) {
      if (!revision) return false;
      const next = words[index + 1];
      if (next && !isRevWord(next)) {
        if (!revision.includes(next)) return false;
        index += 1;
      }
      continue;
    }
    if (!text.includes(word)) return false;
  }
  return true;
}

export function searchResultLine(drawing: Drawing, folderName?: string): string {
  const folder = folderName?.trim() || displayFolder(drawing.folder);
  const level = displayLevel(drawing.level);
  const revision = drawing.revision?.trim() ? `Rev ${drawing.revision.trim()}` : '';
  return [drawing.sheet_number, revision, folder, level].filter(Boolean).join(' · ');
}

export function searchCurrentDrawings(
  drawings: readonly Drawing[],
  query: string,
  folderNameFor?: (drawing: Drawing) => string,
): { hits: DrawingSearchHit[]; total: number; capped: boolean } {
  const matched = drawings.filter((drawing) => drawingMatchesQuery(drawing, query));
  const total = matched.length;
  const hits = matched.slice(0, SEARCH_RESULT_CAP).map((drawing) => ({
    drawing,
    line: searchResultLine(drawing, folderNameFor?.(drawing)),
  }));
  return { hits, total, capped: total > SEARCH_RESULT_CAP };
}

export function searchCapLine(shown: number, total: number): string {
  return `Showing ${shown} of ${total}. Keep typing to narrow it down.`;
}

export function searchEmptyLine(query: string): string {
  return `No drawings match "${query.trim()}"`;
}
