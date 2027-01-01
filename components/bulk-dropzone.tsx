import type { IncomingDrawingFile } from '@/lib/bulkDrawingCollect';
import type { ReactNode } from 'react';

/** Native has no folder drop. Pickers live on the upload screen. */
export function BulkDropzone({
  children,
}: {
  disabled?: boolean;
  onFiles: (files: IncomingDrawingFile[]) => void;
  children: ReactNode;
}) {
  return children;
}

export async function collectDroppedFiles(_dataTransfer: unknown): Promise<IncomingDrawingFile[]> {
  return [];
}
