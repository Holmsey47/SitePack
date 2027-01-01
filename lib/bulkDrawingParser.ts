import { hasPdfMagic, pdfMagicError } from './pdfMagic.ts';

/** Safe batch caps. The live drawings bucket is 50 MB per object. */
export const MAX_PDFS_PER_BATCH = 100;
export const MAX_PDF_BYTES = 52_428_800;
export const MAX_ZIP_UNCOMPRESSED_BYTES = 209_715_200;

export type NamedDrawingFile = {
  path: string;
  bytes: Uint8Array;
};

export type ParsedDrawingName = {
  title: string;
  sheetNumber: string | null;
  revision: string | null;
  revisionFromName: boolean;
};

export type QueuedDrawingFile = {
  id: string;
  path: string;
  fileName: string;
  bytes: Uint8Array;
  title: string;
  sheetNumber: string;
  revision: string;
  revisionFromName: boolean;
};

export type SkippedDrawingFile = {
  path: string;
  reason: string;
};

export type QueueBuildResult = {
  files: QueuedDrawingFile[];
  skipped: SkippedDrawingFile[];
  skippedNote: string;
};

const PDF_EXT = /\.pdf$/i;

export function normalizeLabel(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/\s+/g, ' ');
}

export function normalizeKey(value: string | null | undefined): string {
  return normalizeLabel(value).toLocaleLowerCase();
}

export function fileBaseName(path: string): string {
  const cleaned = path.replace(/\\/g, '/');
  const parts = cleaned.split('/');
  return parts[parts.length - 1] ?? cleaned;
}

export function isPdfFileName(name: string): boolean {
  return PDF_EXT.test(fileBaseName(name));
}

/** Dotfiles, AppleDouble, and the macOS ZIP folder never become drawings. */
export function shouldSkipDrawingPath(path: string): string | null {
  const cleaned = path.replace(/\\/g, '/');
  const parts = cleaned.split('/').filter((part) => part.length > 0);
  if (parts.some((part) => part === '__MACOSX')) return 'Skipped a Mac metadata folder.';
  const base = parts[parts.length - 1] ?? '';
  if (!base) return 'Skipped an empty name.';
  if (base.startsWith('.')) return 'Skipped a hidden file.';
  if (base.startsWith('._')) return 'Skipped a Mac metadata file.';
  if (!isPdfFileName(base)) return 'Skipped a non-PDF file.';
  return null;
}

function collapseName(stem: string): string {
  return stem.replace(/_/g, ' ').replace(/\.+/g, ' ').replace(/\s+/g, ' ').trim();
}

const SHEET_TOKEN = '[A-Za-z]{1,3}-?\\d{1,4}[A-Za-z]?';
const SHEET_HEAD = new RegExp(`^(${SHEET_TOKEN})\\s+(.+)$`);
const SHEET_TAIL = new RegExp(`^(.+?)\\s+(${SHEET_TOKEN})$`);

/**
 * Revision tokens anywhere in the name: Rev X, Rev. X, RevX, (Rev B), or a
 * standalone R3 / P1 / C2 / T01. Sheet numbers such as R-201 stay sheet numbers.
 */
const REV_WORD =
  /(?:^|[^A-Za-z0-9])\(?\s*rev(?:ision)?\.?\s*[-._]?\s*([A-Za-z0-9]{1,6})\s*\)?(?![A-Za-z0-9])/i;
const REV_SHORT = /(?:^|[^A-Za-z0-9-])([RCPT]\d{1,3})(?![A-Za-z0-9-])/i;

function stripMatch(stem: string, match: RegExpExecArray): string {
  const start = match.index ?? 0;
  const end = start + match[0].length;
  return collapseName(`${stem.slice(0, start)} ${stem.slice(end)}`);
}

export function findRevisionToken(stem: string): { revision: string; rest: string } | null {
  const word = REV_WORD.exec(stem);
  if (word?.[1]) return { revision: word[1], rest: stripMatch(stem, word) };
  const short = REV_SHORT.exec(stem);
  if (short?.[1]) return { revision: short[1].toUpperCase(), rest: stripMatch(stem, short) };
  return null;
}

export function parseDrawingFileName(fileName: string): ParsedDrawingName {
  const base = fileBaseName(fileName).replace(PDF_EXT, '');
  let stem = collapseName(base);
  let sheetNumber: string | null = null;
  const sheetMatch = SHEET_HEAD.exec(stem);
  if (sheetMatch) {
    sheetNumber = sheetMatch[1] ?? null;
    stem = collapseName(sheetMatch[2] ?? stem);
  }
  const found = findRevisionToken(stem);
  if (found) stem = found.rest;
  if (!sheetNumber) {
    const again = SHEET_HEAD.exec(stem);
    if (again) {
      sheetNumber = again[1] ?? null;
      stem = collapseName(again[2] ?? stem);
    }
  }
  if (!sheetNumber) {
    const tail = SHEET_TAIL.exec(stem);
    if (tail?.[1] && tail[2]) {
      sheetNumber = tail[2];
      stem = collapseName(tail[1]);
    }
  }
  const title = stem || collapseName(base) || 'Drawing';
  return {
    title,
    sheetNumber,
    revision: found?.revision ?? null,
    revisionFromName: Boolean(found?.revision),
  };
}

export function skippedFilesNote(ready: number, skipped: number): string {
  if (ready <= 0 && skipped <= 0) return '';
  const pdfWord = ready === 1 ? 'PDF' : 'PDFs';
  if (skipped <= 0) return `${ready} ${pdfWord} ready`;
  const skipWord = skipped === 1 ? 'non-PDF' : 'non-PDFs';
  return `${ready} ${pdfWord} ready · ${skipped} ${skipWord} skipped`;
}

export function nextRevision(current: string): string {
  const value = current.trim();
  if (!value) return '';
  const numbered = /^(.*?)(\d+)$/.exec(value);
  if (numbered) {
    const prefix = numbered[1] ?? '';
    const digits = numbered[2] ?? '0';
    const next = String(Number(digits) + 1).padStart(digits.length, '0');
    return `${prefix}${next}`;
  }
  if (/^[A-Za-z]$/.test(value)) {
    const code = value.toUpperCase().charCodeAt(0);
    if (code >= 65 && code < 90) return String.fromCharCode(code + 1);
  }
  if (/^[A-Za-z]+$/.test(value)) {
    const upper = value.toUpperCase();
    const chars = upper.split('');
    for (let i = chars.length - 1; i >= 0; i -= 1) {
      if (chars[i] !== 'Z') {
        chars[i] = String.fromCharCode(chars[i]!.charCodeAt(0) + 1);
        return chars.join('');
      }
      chars[i] = 'A';
    }
    return `A${chars.join('')}`;
  }
  return `${value}.1`;
}

export function pdfSizeError(byteLength: number): string | null {
  if (byteLength > MAX_PDF_BYTES) return 'That PDF is over 50 MB.';
  if (byteLength <= 0) return 'That PDF is empty.';
  return null;
}

export function validatePdfBytes(bytes: Uint8Array): string | null {
  const size = pdfSizeError(bytes.byteLength);
  if (size) return size;
  if (!hasPdfMagic(bytes)) return pdfMagicError();
  return null;
}

let queueSeq = 0;

export function queueIdFor(path: string): string {
  queueSeq += 1;
  return `${queueSeq}:${path}`;
}

export function buildDrawingQueue(files: NamedDrawingFile[]): QueueBuildResult {
  const queued: QueuedDrawingFile[] = [];
  const skipped: SkippedDrawingFile[] = [];
  for (const file of files) {
    const skip = shouldSkipDrawingPath(file.path);
    if (skip) {
      skipped.push({ path: file.path, reason: skip });
      continue;
    }
    const invalid = validatePdfBytes(file.bytes);
    if (invalid) {
      skipped.push({ path: file.path, reason: invalid });
      continue;
    }
    const parsed = parseDrawingFileName(file.path);
    queued.push({
      id: queueIdFor(file.path),
      path: file.path,
      fileName: fileBaseName(file.path),
      bytes: file.bytes,
      title: parsed.title,
      sheetNumber: parsed.sheetNumber ?? '',
      revision: parsed.revision ?? '',
      revisionFromName: parsed.revisionFromName,
    });
  }
  if (queued.length > MAX_PDFS_PER_BATCH) {
    throw new Error(`A batch can have at most ${MAX_PDFS_PER_BATCH} PDFs.`);
  }
  return {
    files: queued,
    skipped,
    skippedNote: skippedFilesNote(queued.length, skipped.length),
  };
}
