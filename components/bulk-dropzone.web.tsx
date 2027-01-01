import { theme } from '@/lib/theme';
import type { IncomingDrawingFile } from '@/lib/bulkDrawingCollect';
import { createElement, useRef, useState, type DragEvent, type ReactNode } from 'react';

type FileSystemEntryLike = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (ok: (file: File) => void, err?: (error: Error) => void) => void;
  createReader?: () => {
    readEntries: (ok: (entries: FileSystemEntryLike[]) => void, err?: (error: Error) => void) => void;
  };
};

async function readFile(file: File, path: string): Promise<IncomingDrawingFile> {
  return { path, bytes: new Uint8Array(await file.arrayBuffer()) };
}

async function readEntry(entry: FileSystemEntryLike, prefix: string): Promise<IncomingDrawingFile[]> {
  const path = prefix ? `${prefix}/${entry.name}` : entry.name;
  if (entry.isFile && entry.file) {
    const file = await new Promise<File>((resolve, reject) => entry.file!(resolve, reject));
    return [await readFile(file, path)];
  }
  if (!entry.isDirectory || !entry.createReader) return [];
  const reader = entry.createReader();
  const children: FileSystemEntryLike[] = [];
  for (;;) {
    const batch = await new Promise<FileSystemEntryLike[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (batch.length === 0) break;
    children.push(...batch);
  }
  const nested = await Promise.all(children.map((child) => readEntry(child, path)));
  return nested.flat();
}

export async function collectDroppedFiles(dataTransfer: DataTransfer): Promise<IncomingDrawingFile[]> {
  const items = dataTransfer.items;
  if (items && items.length > 0 && typeof items[0]?.webkitGetAsEntry === 'function') {
    const entries = Array.from(items)
      .map((item) => item.webkitGetAsEntry() as FileSystemEntryLike | null)
      .filter((entry): entry is FileSystemEntryLike => entry != null);
    if (entries.length > 0) {
      const nested = await Promise.all(entries.map((entry) => readEntry(entry, '')));
      return nested.flat();
    }
  }
  return Promise.all(Array.from(dataTransfer.files).map((file) => readFile(file, file.name)));
}

export async function filesFromList(list: FileList | null, folder: boolean): Promise<IncomingDrawingFile[]> {
  if (!list) return [];
  return Promise.all(
    Array.from(list).map((file) => {
      const relative = folder && 'webkitRelativePath' in file ? String(file.webkitRelativePath || file.name) : file.name;
      return readFile(file, relative || file.name);
    })
  );
}

/** Desktop drop target. Recursive folder drops use webkitGetAsEntry. */
export function BulkDropzone({
  disabled,
  onFiles,
  children,
}: {
  disabled?: boolean;
  onFiles: (files: IncomingDrawingFile[]) => void;
  children: ReactNode;
}) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);

  async function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    depth.current = 0;
    setOver(false);
    if (disabled) return;
    const files = await collectDroppedFiles(event.dataTransfer);
    if (files.length > 0) onFiles(files);
  }

  return createElement(
    'div',
    {
      onDragEnter: (event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        depth.current += 1;
        setOver(true);
      },
      onDragOver: (event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
      },
      onDragLeave: (event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setOver(false);
      },
      onDrop: (event: DragEvent<HTMLDivElement>) => {
        void handleDrop(event);
      },
      style: {
        border: `2px dashed ${over ? theme.current : theme.line}`,
        borderRadius: 12,
        padding: 16,
        background: over ? theme.surfaceAlt : theme.surface,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
      },
    },
    children
  );
}
