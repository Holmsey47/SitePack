import { unzipSync, type UnzipFileInfo } from 'fflate';
import {
  MAX_PDF_BYTES,
  MAX_PDFS_PER_BATCH,
  MAX_ZIP_UNCOMPRESSED_BYTES,
  fileBaseName,
  shouldSkipDrawingPath,
  type NamedDrawingFile,
} from './bulkDrawingParser.ts';

const UNIX_MASK = 0xf000;
const UNIX_SYMLINK = 0xa000;
const UNIX_DIR = 0x4000;

export class ZipDrawingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipDrawingError';
  }
}

/** Path traversal, absolute paths, null bytes, and Windows drive prefixes. */
export function zipPathIsUnsafe(name: string): boolean {
  if (!name || name.includes('\0')) return true;
  if (name.includes('\\')) return true;
  if (name.startsWith('/') || name.startsWith('\\')) return true;
  if (/^[A-Za-z]:/.test(name)) return true;
  const parts = name.split('/');
  return parts.some((part) => part === '..');
}

export function zipEntryIsSymlink(attrs: number): boolean {
  const unix = (attrs >>> 16) & 0xffff;
  return (unix & UNIX_MASK) === UNIX_SYMLINK;
}

export function zipEntryIsDirectory(name: string, attrs: number): boolean {
  if (name.endsWith('/')) return true;
  const unix = (attrs >>> 16) & 0xffff;
  return (unix & UNIX_MASK) === UNIX_DIR;
}

function inspectZipEntries(entries: UnzipFileInfo[]): { pdfCount: number; uncompressed: number } {
  let uncompressed = 0;
  let pdfCount = 0;
  for (const entry of entries) {
    if (zipPathIsUnsafe(entry.name)) {
      throw new ZipDrawingError('That ZIP has an unsafe file path.');
    }
    if (zipEntryIsSymlink(entry.attrs)) {
      throw new ZipDrawingError('That ZIP contains a symlink.');
    }
    uncompressed += entry.originalSize;
    if (uncompressed > MAX_ZIP_UNCOMPRESSED_BYTES) {
      throw new ZipDrawingError('That ZIP is over 200 MB uncompressed.');
    }
    if (zipEntryIsDirectory(entry.name, entry.attrs)) continue;
    if (shouldSkipDrawingPath(entry.name)) continue;
    if (entry.originalSize > MAX_PDF_BYTES) {
      throw new ZipDrawingError('A PDF in that ZIP is over 50 MB.');
    }
    pdfCount += 1;
    if (pdfCount > MAX_PDFS_PER_BATCH) {
      throw new ZipDrawingError(`A batch can have at most ${MAX_PDFS_PER_BATCH} PDFs.`);
    }
  }
  return { pdfCount, uncompressed };
}

/**
 * Pure-JS ZIP extract. fflate does not use Node zlib, so Hermes and the browser
 * can both read a drawing pack. Directory metadata is checked before inflate.
 */
export function extractDrawingZip(bytes: Uint8Array): {
  files: NamedDrawingFile[];
  skipped: { path: string; reason: string }[];
} {
  if (bytes.byteLength < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new ZipDrawingError('That file is not a ZIP.');
  }
  const seen: UnzipFileInfo[] = [];
  try {
    unzipSync(bytes, {
      filter: (file) => {
        seen.push(file);
        return false;
      },
    });
  } catch (err) {
    if (err instanceof ZipDrawingError) throw err;
    throw new ZipDrawingError('Could not read that ZIP.');
  }
  inspectZipEntries(seen);

  let extracted: Record<string, Uint8Array>;
  try {
    extracted = unzipSync(bytes, {
      filter: (file) => {
        if (zipEntryIsDirectory(file.name, file.attrs)) return false;
        return shouldSkipDrawingPath(file.name) == null;
      },
    });
  } catch {
    throw new ZipDrawingError('Could not read that ZIP.');
  }

  const files: NamedDrawingFile[] = [];
  const skipped: { path: string; reason: string }[] = [];
  for (const entry of seen) {
    if (zipEntryIsDirectory(entry.name, entry.attrs)) continue;
    const skip = shouldSkipDrawingPath(entry.name);
    if (skip) {
      skipped.push({ path: entry.name, reason: skip });
      continue;
    }
    const data = extracted[entry.name];
    if (!data) {
      skipped.push({ path: entry.name, reason: 'Could not read that PDF.' });
      continue;
    }
    files.push({ path: entry.name, bytes: data });
  }
  return { files, skipped };
}

export function looksLikeZipName(name: string): boolean {
  return fileBaseName(name).toLowerCase().endsWith('.zip');
}
