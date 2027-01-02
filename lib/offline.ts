import { PACK_DIRECTORY_CREATE } from '@/data/walk';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { removeDrawingSeenKeys } from '@/lib/drawingSeenQueue';
import { deleteSnagIndexedDb, removeSnagQueueKeys } from '@/lib/snagQueue';

import type { SnagList } from '@/data/snags';
import type { Drawing, HomeSite, ManifestItem } from '@/data/types';
import { drawingCacheRequest, drawingCacheUrl, legacyDrawingCacheKeys } from '@/lib/drawingCache';
import { drawingIdsToDelete, siteIdsFromPackKeys } from '@/lib/offlinePack';
import { documentNativeDisk } from '@/lib/nativeDisk';
import {
  nativeMetaKeys,
  readNativeMeta,
  readNativeOwner,
  verifiedPackItems,
  writeNativeMeta,
  writeNativeOwner,
  type NativeOwner,
} from '@/lib/nativeMetaStore';
import { nativeDrawingFileName } from '@/lib/nativePackPath';
import { clearVariationQueue } from '@/lib/variationQueue';
import {
  cacheReadable,
  claimCacheSession,
  createCacheSession,
  finishClaim,
  editOwnedCache,
  forgetSessionCache,
  readOwned,
  writePackFiles,
  writeStillCurrent,
  type CacheSession,
} from '@/lib/offlineGuard';

const SITES_KEY = 'sitepack.offline.sites';
const PULSE_KEY = 'sitepack.offline.pulse';
const OWNER_KEY = 'sitepack.offline.owner';
const PACK_KEY = (siteId: string) => `sitepack.offline.pack.${siteId}`;
const SNAG_LIST_PREFIX = 'sitepack.offline.snags.';
const snagListKey = (siteId: string) => `${SNAG_LIST_PREFIX}${siteId}`;
const DRAWING_LIST_PREFIX = 'sitepack.offline.drawings.';
const drawingListKey = (siteId: string) => `${DRAWING_LIST_PREFIX}${siteId}`;

export type OfflinePackMeta = {
  siteId: string;
  downloadedAt: string;
  items: Array<{
    drawingId: string;
    revision: string;
    title: string;
    localUri?: string;
    fileSizeBytes: number | null;
    /** Display only. Copied from the manifest. */
    level: string | null;
    sheetNumber?: string | null;
    folder?: string;
    dated?: string | null;
    updatedAt?: string | null;
  }>;
};

const session: CacheSession & { companyId: string } = { ...createCacheSession(), companyId: '' };
let wipeRunning = false;
let nativeDisk = Platform.OS === 'web' ? null : documentNativeDisk();

function nativeOwner(): NativeOwner | null {
  if (!nativeDisk || !session.userId) return null;
  return { userId: session.userId, companyId: session.companyId };
}

function readJson<T>(key: string): T | null {
  if (nativeDisk) return readNativeMeta<T>(nativeDisk, key, readNativeOwner(nativeDisk) ?? nativeOwner());
  try {
    const raw = globalThis.localStorage?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  if (nativeDisk) {
    const owner = nativeOwner() ?? readNativeOwner(nativeDisk);
    if (!owner) return;
    writeNativeMeta(nativeDisk, key, owner, value);
    return;
  }
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota
  }
}

function persistedOwnerUserId(): string | null {
  if (nativeDisk) return readNativeOwner(nativeDisk)?.userId ?? null;
  const stored = readJson<{ userId?: string }>(OWNER_KEY);
  return typeof stored?.userId === 'string' && stored.userId ? stored.userId : null;
}

function writeOwner(userId: string) {
  if (nativeDisk) {
    writeNativeOwner(nativeDisk, { userId, companyId: session.companyId });
    return;
  }
  writeJson(OWNER_KEY, { userId });
}

function clearLocalMetadata() {
  if (nativeDisk) nativeDisk.clear();
  try {
    const store = globalThis.localStorage;
    if (store) {
      const keys: string[] = [];
      for (let index = 0; index < store.length; index += 1) {
        const key = store.key(index);
        if (!key) continue;
        if (
          key === SITES_KEY ||
          key === PULSE_KEY ||
          key === OWNER_KEY ||
          key.startsWith('sitepack.offline.pack.') ||
          key.startsWith(SNAG_LIST_PREFIX) ||
          key.startsWith(DRAWING_LIST_PREFIX) ||
          key.startsWith('sitepack.variation.')
        ) {
          keys.push(key);
        }
      }
      for (const key of keys) store.removeItem(key);
      removeDrawingSeenKeys(store);
      removeSnagQueueKeys(store);
    }
  } catch {
    // The file delete still runs.
  }
  deleteSnagIndexedDb();
}

async function deleteStoredFiles(): Promise<void> {
  try {
    await clearVariationQueue();
  } catch {
    // The drawing wipe still runs.
  }
  if (Platform.OS === 'web') {
    try {
      await caches.delete('sitepack-drawings');
      await caches.delete('sitepack-pdfjs');
    } catch {
      // Already gone.
    }
    return;
  }
  nativeDisk?.clear();
}

async function wipeStoredBytes(generation: number): Promise<void> {
  if (wipeRunning) return;
  wipeRunning = true;
  const userId = session.userId;
  clearLocalMetadata();
  let deleted = true;
  try {
    await deleteStoredFiles();
  } catch {
    deleted = false;
  }
  wipeRunning = false;
  if (deleted && userId && finishClaim(session, userId, generation)) writeOwner(userId);
}

function canReadCache(): boolean {
  if (wipeRunning && !cacheReadable(session)) return false;
  const read = readOwned(session, () => true, false);
  if (read.wipe) void wipeStoredBytes(session.generation);
  return read.value;
}

/** Drop every cached drawing. Used when the session ends, whoever ended it. */
export async function deleteAllDrawingCaches(): Promise<void> {
  forgetSessionCache(session, clearLocalMetadata);
  try {
    await deleteStoredFiles();
  } catch {
    // Already gone.
  }
}

/** Keep this user's cache. Wipe first when the stored owner is missing or different. */
export async function adoptCacheOwner(userId: string, companyId = ''): Promise<void> {
  if (!userId) return;
  const stored = nativeDisk ? readNativeOwner(nativeDisk) : null;
  if (companyId) session.companyId = companyId;
  else if (stored?.userId === userId) session.companyId = stored.companyId;
  const companyChanged =
    Boolean(companyId) && Boolean(stored?.companyId) && stored?.userId === userId && stored.companyId !== companyId;
  const action = companyChanged ? 'replaced' : claimCacheSession(session, userId);
  if (companyChanged) {
    session.generation += 1;
    session.ownerUserId = null;
    session.userId = userId;
  }
  if (action === 'kept') {
    writeOwner(userId);
    return;
  }
  const generation = session.generation;
  clearLocalMetadata();
  let deleted = true;
  try {
    await deleteStoredFiles();
  } catch {
    deleted = false;
  }
  if (!deleted || !finishClaim(session, userId, generation)) return;
  writeOwner(userId);
}

const COUNTS_PREFIX = 'sitepack.offline.counts.';
const PEOPLE_PREFIX = 'sitepack.offline.people.';

export function cacheSiteCounts(siteId: string, counts: Partial<Record<string, number>>) {
  if (!siteId || !canReadCache()) return;
  writeJson(`${COUNTS_PREFIX}${siteId}`, counts);
}

export function readCachedSiteCounts(siteId: string): Partial<Record<string, number>> | null {
  if (!siteId || (wipeRunning && !cacheReadable(session))) return null;
  const read = readOwned(session, () => readJson<Partial<Record<string, number>>>(`${COUNTS_PREFIX}${siteId}`), null);
  if (read.wipe) void wipeStoredBytes(session.generation);
  return read.value;
}

export function cacheSitePeople(siteId: string, rows: unknown[]) {
  if (!siteId || !canReadCache()) return;
  writeJson(`${PEOPLE_PREFIX}${siteId}`, rows);
}

export function readCachedSitePeople<T>(siteId: string): T[] | null {
  if (!siteId || (wipeRunning && !cacheReadable(session))) return null;
  const read = readOwned(session, () => readJson<T[]>(`${PEOPLE_PREFIX}${siteId}`), null);
  if (read.wipe) void wipeStoredBytes(session.generation);
  return read.value;
}

export function cacheAssignedSites(sites: HomeSite[]) {
  if (!canReadCache()) return;
  writeJson(SITES_KEY, sites);
}

export function cachePulseSites(rows: unknown[]) {
  if (!canReadCache()) return;
  writeJson(PULSE_KEY, rows);
}

export function readCachedPulseSites<T>(): T[] {
  if (wipeRunning && !cacheReadable(session)) return [];
  const read = readOwned(session, () => readJson<T[]>(PULSE_KEY) ?? [], [] as T[]);
  if (read.wipe) void wipeStoredBytes(session.generation);
  return read.value;
}

/** Last snag list this phone loaded for the site. Cleared with the rest of the offline cache. */
export function cacheSnagList(siteId: string, list: SnagList) {
  if (!siteId || !canReadCache()) return;
  writeJson(snagListKey(siteId), list);
}

export function readCachedSnagList(siteId: string): SnagList | null {
  if (!siteId || (wipeRunning && !cacheReadable(session))) return null;
  const read = readOwned(session, () => readJson<SnagList>(snagListKey(siteId)), null);
  if (read.wipe) void wipeStoredBytes(session.generation);
  return read.value;
}

/** Last drawing list this phone loaded for the site. Used when there is no signal. */
export function cacheSiteDrawings(siteId: string, drawings: Drawing[]) {
  if (!siteId || !canReadCache()) return;
  writeJson(drawingListKey(siteId), drawings);
}

export function readCachedSiteDrawings(siteId: string): Drawing[] | null {
  if (!siteId || (wipeRunning && !cacheReadable(session))) return null;
  const read = readOwned(session, () => readJson<Drawing[]>(drawingListKey(siteId)), null);
  if (read.wipe) void wipeStoredBytes(session.generation);
  return read.value;
}

export function readCachedSites(): HomeSite[] {
  if (wipeRunning && !cacheReadable(session)) return [];
  const read = readOwned(session, () => readJson<HomeSite[]>(SITES_KEY) ?? [], [] as HomeSite[]);
  if (read.wipe) void wipeStoredBytes(session.generation);
  return read.value;
}

export function readPackMeta(siteId: string): OfflinePackMeta | null {
  if (wipeRunning && !cacheReadable(session)) return null;
  const read = readOwned(session, () => readJson<OfflinePackMeta>(PACK_KEY(siteId)), null);
  if (read.wipe) void wipeStoredBytes(session.generation);
  const meta = read.value;
  if (!meta || !nativeDisk) return meta;
  const items = verifiedPackItems(nativeDisk, siteId, meta.items).map((item) => ({
    ...item,
    localUri: nativeDisk?.drawingUri(siteId, item.drawingId),
  }));
  if (items.length === 0) return null;
  return { ...meta, items };
}

export function cachedPackSiteIds(): string[] {
  if (!canReadCache()) return [];
  try {
    if (nativeDisk) return siteIdsFromPackKeys(nativeMetaKeys(nativeDisk));
    const store = globalThis.localStorage;
    if (!store) return [];
    const keys: string[] = [];
    for (let index = 0; index < store.length; index += 1) {
      const key = store.key(index);
      if (key) keys.push(key);
    }
    return siteIdsFromPackKeys(keys);
  } catch {
    return [];
  }
}

async function removeDrawingFiles(
  siteId: string,
  dropIds: readonly string[],
  currentIds: readonly string[],
  allowed: () => boolean = () => true
): Promise<void> {
  if (!allowed()) return;
  if (Platform.OS === 'web') {
    try {
      const cache = await caches.open('sitepack-drawings');
      const meta = readPackMeta(siteId);
      for (const id of dropIds) {
        if (!allowed()) return;
        const revision = meta?.items.find((item) => item.drawingId === id)?.revision ?? '';
        await cache.delete(drawingCacheRequest(id, revision));
        for (const key of legacyDrawingCacheKeys(id)) {
          await cache.delete(key);
        }
      }
    } catch {
      // The meta write still drops the superseded rows.
    }
    return;
  }
  try {
    const folder = new Directory(Paths.document, 'sitepack', siteId);
    if (!folder.exists) return;
    const keep = new Set(currentIds);
    for (const id of dropIds) {
      if (!allowed()) return;
      const file = new File(folder, nativeDrawingFileName(id));
      if (file.exists) file.delete();
    }
    for (const entry of folder.list()) {
      if (!allowed()) return;
      if (entry instanceof Directory) continue;
      const name = decodeURIComponent(entry.uri.split('/').pop() ?? '');
      if (!name.endsWith('.pdf')) continue;
      const id = name.slice(0, -'.pdf'.length);
      if (!keep.has(id) && entry.exists) entry.delete();
    }
  } catch {
    // A missing folder is already clean.
  }
}

/** Drop cached files for one site when the person is removed from it. */
export async function deleteSiteCache(siteId: string): Promise<void> {
  const ids = readPackMeta(siteId)?.items.map((item) => item.drawingId) ?? [];
  try {
    if (nativeDisk) {
      nativeDisk.remove(`${PACK_KEY(siteId)}.json`);
      nativeDisk.remove(`${drawingListKey(siteId)}.json`);
    } else {
      globalThis.localStorage?.removeItem(PACK_KEY(siteId));
      globalThis.localStorage?.removeItem(drawingListKey(siteId));
    }
  } catch {
    // The files still go.
  }
  await removeDrawingFiles(siteId, ids, []);
  if (Platform.OS === 'web') return;
  try {
    const folder = new Directory(Paths.document, 'sitepack', siteId);
    if (folder.exists) folder.delete();
  } catch {
    // Already gone.
  }
}

/** Delete superseded revisions that are still on disk after a sync that did not re-download. */
export async function deleteSupersededDrawings(siteId: string, currentIds: readonly string[]): Promise<void> {
  if (!canReadCache()) return;
  const startedGeneration = session.generation;
  const startedUser = session.userId;
  const allowed = () => writeStillCurrent(session, startedGeneration, startedUser);
  if (!allowed()) return;
  const meta = readPackMeta(siteId);
  if (!allowed()) return;
  const dropIds = drawingIdsToDelete(meta?.items.map((item) => item.drawingId) ?? [], currentIds);
  await editOwnedCache({
    allowed,
    mutate: () => removeDrawingFiles(siteId, dropIds, currentIds, allowed),
    commit: () => {
      if (!meta || !allowed()) return;
      const keep = new Set(currentIds);
      const items = meta.items.filter((item) => keep.has(item.drawingId));
      if (items.length === meta.items.length) return;
      writeJson(PACK_KEY(siteId), { ...meta, items });
    },
  });
}

export async function downloadCurrentPack(
  siteId: string,
  items: ManifestItem[],
  onProgress?: (done: number, total: number) => void
): Promise<OfflinePackMeta> {
  if (!canReadCache()) throw new Error('Download stopped.');
  const startedGeneration = session.generation;
  const startedUser = session.userId;
  const allowed = () => writeStillCurrent(session, startedGeneration, startedUser);
  const saved: OfflinePackMeta = {
    siteId,
    downloadedAt: new Date().toISOString(),
    items: [],
  };
  const previousIds = readPackMeta(siteId)?.items.map((item) => item.drawingId) ?? [];
  const currentIds = items.map((item) => item.drawing_id);
  const dropIds = drawingIdsToDelete(previousIds, currentIds);
  let done = 0;

  const commit = async () => {
    if (!allowed()) return;
    await removeDrawingFiles(siteId, dropIds, currentIds);
    if (!allowed()) return;
    writeJson(PACK_KEY(siteId), saved);
  };

  if (Platform.OS === 'web') {
    const cache = await caches.open('sitepack-drawings');
    const outcome = await writePackFiles({
      allowed,
      items,
      write: async (item) => {
        const response = await fetch(item.signed_url);
        if (!response.ok) throw new Error('Download failed — retry. Current pointer was not changed.');
        if (!allowed()) return;
        await cache.put(drawingCacheRequest(item.drawing_id, item.revision), response);
        done += 1;
        onProgress?.(done, items.length);
        saved.items.push(packItemFromManifest(siteId, item));
      },
      discard: async (item) => {
        try {
          await cache.delete(drawingCacheRequest(item.drawing_id, item.revision));
          for (const key of legacyDrawingCacheKeys(item.drawing_id)) {
            await cache.delete(key);
          }
        } catch {
          // The wipe already removed the cache.
        }
        saved.items = saved.items.filter((row) => row.drawingId !== item.drawing_id);
      },
      commit,
    });
    if (outcome === 'cancelled') throw new Error('Download stopped.');
    const { cachePdfjsAssets } = await import('@/lib/pdfjsCache');
    await cachePdfjsAssets().catch(() => undefined);
    return saved;
  }

  const folder = new Directory(Paths.document, 'sitepack', siteId);
  if (!allowed()) throw new Error('Download stopped.');
  folder.create(PACK_DIRECTORY_CREATE);
  const outcome = await writePackFiles({
    allowed,
    items,
    write: async (item) => {
      if (!allowed()) return;
      const destination = new File(folder, nativeDrawingFileName(item.drawing_id));
      const downloaded = await File.downloadFileAsync(item.signed_url, destination, { idempotent: true });
      if (!allowed()) return;
      done += 1;
      onProgress?.(done, items.length);
      saved.items.push({
        ...packItemFromManifest(siteId, item),
        localUri: nativeDisk?.drawingUri(siteId, item.drawing_id) ?? downloaded.uri,
      });
    },
    discard: async (item) => {
      try {
        const destination = new File(folder, nativeDrawingFileName(item.drawing_id));
        if (destination.exists) destination.delete();
      } catch {
        // The wipe already removed the folder.
      }
      saved.items = saved.items.filter((row) => row.drawingId !== item.drawing_id);
    },
    commit,
  });
  if (outcome === 'cancelled') throw new Error('Download stopped.');
  return saved;
}

function packItemFromManifest(siteId: string, item: ManifestItem): OfflinePackMeta['items'][number] {
  const cached = readCachedSiteDrawings(siteId)?.find((row) => row.id === item.drawing_id);
  return {
    drawingId: item.drawing_id,
    revision: item.revision,
    title: item.title,
    fileSizeBytes: item.file_size_bytes,
    level: item.level ?? cached?.level ?? null,
    sheetNumber: item.sheet_number ?? cached?.sheet_number ?? null,
    folder: cached?.folder,
    dated: item.dated ?? cached?.dated ?? null,
    updatedAt: cached?.updated_at || item.dated || null,
  };
}

export async function localDrawingUri(siteId: string, drawingId: string): Promise<string | null> {
  if (!canReadCache()) return null;
  const meta = readPackMeta(siteId);
  const hit = meta?.items.find((item) => item.drawingId === drawingId);
  if (Platform.OS === 'web') {
    try {
      const cache = await caches.open('sitepack-drawings');
      const revision = hit?.revision ?? '';
      const matchOptions = { ignoreSearch: true, ignoreVary: true };
      const matchSaved = async (revisionKey: string) => {
        const url = drawingCacheUrl(drawingId, revisionKey);
        // WebKit matches the URL string more reliably than a Request for this cache key.
        const hit = (await cache.match(url, matchOptions)) ?? (await cache.match(drawingCacheRequest(drawingId, revisionKey), matchOptions));
        return hit ? url : null;
      };
      let cachedUrl = revision ? await matchSaved(revision) : null;
      if (!cachedUrl) {
        const listed = readCachedSiteDrawings(siteId)?.find((row) => row.id === drawingId);
        if (listed?.revision) cachedUrl = await matchSaved(listed.revision);
      }
      if (!cachedUrl) {
        try {
          const legacy = await cache.match(drawingId, matchOptions);
          if (legacy) cachedUrl = drawingId;
        } catch {
          cachedUrl = null;
        }
      }
      // Return the cache key, not a blob URL. WebKit can fail fetch() on blob: URLs.
      return cachedUrl;
    } catch {
      return null;
    }
  }
  if (nativeDisk?.drawingExists(siteId, drawingId)) return nativeDisk.drawingUri(siteId, drawingId);
  return null;
}

export function isPackReady(siteId: string, currentIds: string[]): boolean {
  const meta = readPackMeta(siteId);
  if (!meta) return false;
  return currentIds.every((id) => meta.items.some((item) => item.drawingId === id));
}

session.ownerUserId = persistedOwnerUserId();
if (nativeDisk) session.companyId = readNativeOwner(nativeDisk)?.companyId ?? '';

/** The user the on-device cache belongs to, or null when nobody owns it yet. */
export function cacheOwnerUserId(): string | null {
  return session.ownerUserId;
}
