/**
 * One Cache Storage key per drawing. A bare drawing id is resolved against the
 * current page URL, so a write on the pack page and a read on the viewer page
 * miss each other. Signed-URL query strings also change every session.
 */
export const DRAWING_CACHE_ORIGIN = 'https://sitepack.cache';

export function drawingCachePath(drawingId: string, revision: string): string {
  const id = encodeURIComponent(drawingId.trim());
  const rev = encodeURIComponent((revision.trim() || 'none').replace(/\s+/g, '_'));
  return `/offline/drawings/${id}/${rev}.pdf`;
}

/** Absolute synthetic URL used for both cache.put and cache.match. */
export function drawingCacheUrl(drawingId: string, revision: string): string {
  return `${DRAWING_CACHE_ORIGIN}${drawingCachePath(drawingId, revision)}`;
}

export function drawingCacheRequest(drawingId: string, revision: string): Request {
  return new Request(drawingCacheUrl(drawingId, revision));
}

/** Older packs stored the bare drawing id. Keep reading those until the next download. */
export function legacyDrawingCacheKeys(drawingId: string): string[] {
  const id = drawingId.trim();
  return id ? [id] : [];
}

export type DrawingCacheMatch = {
  url: string;
};

/**
 * Pick a cached drawing without using a signed URL.
 * Canonical key first, then the old bare-id key.
 */
export function matchDrawingCacheEntry(
  entries: readonly DrawingCacheMatch[],
  drawingId: string,
  revision: string,
): DrawingCacheMatch | null {
  const canonical = drawingCacheUrl(drawingId, revision);
  const hit = entries.find((entry) => stripSearch(entry.url) === canonical);
  if (hit) return hit;
  const legacy = entries.find((entry) => {
    const url = stripSearch(entry.url);
    return legacyDrawingCacheKeys(drawingId).some(
      (key) => url === key || url.endsWith(`/${key}`) || url.endsWith(key),
    );
  });
  return legacy ?? null;
}

export function stripSearch(url: string): string {
  const cut = url.split('?')[0] ?? url;
  return cut.split('#')[0] ?? cut;
}

/** True when the phone should open the saved PDF before any network read. */
export function preferPhoneCopy(online: boolean, cached: boolean): boolean {
  return cached && !online;
}
