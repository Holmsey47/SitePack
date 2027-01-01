import { Unzip, UnzipInflate, UnzipPassThrough, unzipSync, type UnzipFileInfo } from 'fflate';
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

function concatChunks(chunks: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/** Inflate with a running count of actual bytes, not the ZIP header sizes. */
export function extractZipBytesCapped(bytes: Uint8Array): Record<string, Uint8Array> {
  const extracted: Record<string, Uint8Array> = {};
  let total = 0;
  let failure: ZipDrawingError | null = null;
  const unzipper = new Unzip();
  unzipper.register(UnzipInflate);
  unzipper.register(UnzipPassThrough);
  unzipper.onfile = (file) => {
    if (failure) return;
    if (zipPathIsUnsafe(file.name)) {
      failure = new ZipDrawingError('That ZIP has an unsafe file path.');
      file.terminate();
      return;
    }
    const chunks: Uint8Array[] = [];
    let fileBytes = 0;
    file.ondata = (err, chunk, final) => {
      if (failure) return;
      if (err) {
        failure = new ZipDrawingError('Could not read that ZIP.');
        return;
      }
      if (chunk && chunk.byteLength > 0) {
        fileBytes += chunk.byteLength;
        total += chunk.byteLength;
        if (fileBytes > MAX_PDF_BYTES) {
          failure = new ZipDrawingError('A PDF in that ZIP is over 50 MB.');
          file.terminate();
          return;
        }
        if (total > MAX_ZIP_UNCOMPRESSED_BYTES) {
          failure = new ZipDrawingError('That ZIP is over 200 MB uncompressed.');
          file.terminate();
          return;
        }
        chunks.push(chunk);
      }
      if (final && !failure) extracted[file.name] = concatChunks(chunks, fileBytes);
    };
    file.start();
  };
  try {
    unzipper.push(bytes, true);
  } catch (err) {
    if (err instanceof ZipDrawingError) throw err;
    throw new ZipDrawingError('Could not read that ZIP.');
  }
  if (failure) throw failure;
  return extracted;
}

/**
 * Pure-JS ZIP extract. fflate does not use Node zlib, so Hermes and the browser
 * can both read a drawing pack. Directory metadata is checked before inflate,
 * then actual extracted bytes are capped while unzipping.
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

  const extracted = extractZipBytesCapped(bytes);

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
    if (data.byteLength > MAX_PDF_BYTES) {
      throw new ZipDrawingError('A PDF in that ZIP is over 50 MB.');
    }
    files.push({ path: entry.name, bytes: data });
  }
  return { files, skipped };
}

export function looksLikeZipName(name: string): boolean {
  return fileBaseName(name).toLowerCase().endsWith('.zip');
}
