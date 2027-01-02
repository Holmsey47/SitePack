/** Canonical on-device drawing path. Write and read must use this same name. */
export function nativeDrawingFileName(drawingId: string): string {
  return `${drawingId}.pdf`;
}

export function nativePackFolderParts(siteId: string): readonly ['sitepack', string] {
  return ['sitepack', siteId];
}

export function nativeDrawingRelativePath(siteId: string, drawingId: string): string {
  return `sitepack/${siteId}/${nativeDrawingFileName(drawingId)}`;
}

/** Metadata file for one offline key. The key is the file name, so write and read match. */
export function nativeMetaFileName(key: string): string {
  return `${key}.json`;
}

export function sharePdfFilename(title: string, sheet: string | null | undefined, revision: string | null | undefined): string {
  const parts = [title.trim(), sheet?.trim() ?? '', revision?.trim() ? `Rev ${revision.trim()}` : ''].filter(Boolean);
  const base = parts.join(' ').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'drawing';
  return `${base}.pdf`;
}
