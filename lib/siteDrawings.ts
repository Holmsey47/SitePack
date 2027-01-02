import { repo } from '@/data/index';
import type { Drawing } from '@/data/types';
import { cacheSiteDrawings, readCachedSiteDrawings, readPackMeta } from '@/lib/offline';
import { drawingsFromPackItems } from '@/lib/offlinePack';
import { withTimeout } from '@/lib/requestTimeout';
import { deviceIsOnline } from '@/lib/variationQueue';

/** Live list when the network works. Otherwise the last list, then the downloaded pack. */
export async function loadSiteDrawings(siteId: string): Promise<{ drawings: Drawing[]; fromPhone: boolean }> {
  const online = await deviceIsOnline();
  if (!online) return { drawings: readOfflineSiteDrawings(siteId), fromPhone: true };
  try {
    const drawings = await withTimeout(repo.listDrawings(siteId));
    cacheSiteDrawings(siteId, drawings);
    return { drawings, fromPhone: false };
  } catch {
    return { drawings: readOfflineSiteDrawings(siteId), fromPhone: true };
  }
}

export function readOfflineSiteDrawings(siteId: string): Drawing[] {
  const cached = readCachedSiteDrawings(siteId);
  if (cached && cached.length > 0) return cached;
  const meta = readPackMeta(siteId);
  if (!meta || meta.items.length === 0) return [];
  return drawingsFromPackItems(siteId, meta.items);
}

/** One saved sheet, for the viewer when the drawings row cannot be read. */
export function readOfflineDrawing(siteId: string, drawingId: string): Drawing | null {
  return readOfflineSiteDrawings(siteId).find((drawing) => drawing.id === drawingId) ?? null;
}
