import type { IncomingDrawingFile } from './bulkDrawingCollect.ts';

/** Native pickers go through expo-document-picker. */
export async function pickWebFolder(): Promise<IncomingDrawingFile[]> {
  return [];
}

export async function pickWebPdfsOrZip(): Promise<IncomingDrawingFile[]> {
  return [];
}
