import { looksLikeZipName, extractDrawingZip, ZipDrawingError } from './bulkDrawingZip.ts';
import {
  buildDrawingQueue,
  type NamedDrawingFile,
  type QueueBuildResult,
  DEFAULT_BATCH_REVISION,
} from './bulkDrawingParser.ts';

export type IncomingDrawingFile = {
  path: string;
  bytes: Uint8Array;
};

/** Expand ZIP archives, then keep only valid PDFs for the review list. */
export function collectDrawingQueue(
  incoming: IncomingDrawingFile[],
  defaultRevision = DEFAULT_BATCH_REVISION
): QueueBuildResult {
  const expanded: NamedDrawingFile[] = [];
  const zipSkipped: { path: string; reason: string }[] = [];
  for (const file of incoming) {
    if (looksLikeZipName(file.path)) {
      const extracted = extractDrawingZip(file.bytes);
      expanded.push(...extracted.files);
      zipSkipped.push(...extracted.skipped);
      continue;
    }
    expanded.push(file);
  }
  const built = buildDrawingQueue(expanded, defaultRevision);
  const skipped = [...zipSkipped, ...built.skipped];
  return {
    files: built.files,
    skipped,
    skippedNote:
      skipped.length === 0
        ? built.skippedNote
        : `${built.files.length} PDF${built.files.length === 1 ? '' : 's'} ready · ${skipped.length} non-PDF${skipped.length === 1 ? '' : 's'} skipped`,
  };
}

export { ZipDrawingError };
