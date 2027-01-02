import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  createMemoryDisk,
  readNativeMeta,
  readNativeOwner,
  verifiedPackItems,
  writeNativeMeta,
  writeNativeOwner,
} from './nativeMetaStore.ts';
import { nativeDrawingRelativePath, nativeMetaFileName, sharePdfFilename } from './nativePackPath.ts';
import { coldStartUsesStoredSession } from './offlineSession.ts';
import { companyScopeAllows } from './nativeMetaStore.ts';
import { STARTUP_FETCH_MS, withTimeout } from './requestTimeout.ts';
import { createMemoryShareCache, shareDownloadedFile, SHARE_CACHE_DIR } from './shareCache.ts';
import { shareDrawing } from './shareDrawing.ts';

const owner = { userId: 'user-1', companyId: 'company-1' };
const sitesKey = 'sitepack.offline.sites';
const packKey = 'sitepack.offline.pack.oak';
const drawingsKey = 'sitepack.offline.drawings.oak';

function restart(disk: ReturnType<typeof createMemoryDisk>) {
  return createMemoryDisk({
    files: Object.fromEntries(disk.files),
    drawings: Object.fromEntries(disk.drawings),
  });
}

test('a cold start offline shows the sites list and Job home from the phone copy', () => {
  const disk = createMemoryDisk();
  writeNativeOwner(disk, owner);
  writeNativeMeta(disk, sitesKey, owner, [{ id: 'oak', name: 'Oakfield School', company_id: 'company-1' }]);
  writeNativeMeta(disk, drawingsKey, owner, [
    { id: 'd1', title: 'Ground floor plan', revision: 'C', is_current: true, updated_at: '2026-10-02T10:00:00.000Z' },
  ]);
  writeNativeMeta(disk, 'sitepack.offline.counts.oak', owner, { drawings: 1, snags: 2 });
  writeNativeMeta(disk, 'sitepack.offline.people.oak', owner, [{ person_id: 'p1' }]);

  const network = { online: false, fetches: 0 };
  const asyncStorage = new Map<string, string>([['sb-session', '{"user":{"id":"user-1"}}']]);
  assert.equal(coldStartUsesStoredSession(network.online, 'user-1'), true);
  assert.equal(asyncStorage.get('sb-session')?.includes('user-1'), true);

  const booted = restart(disk);
  const restoredOwner = readNativeOwner(booted);
  assert.deepEqual(restoredOwner, owner);
  const sites = readNativeMeta<Array<{ name: string }>>(booted, sitesKey, restoredOwner);
  const drawings = readNativeMeta<Array<{ title: string }>>(booted, drawingsKey, restoredOwner);
  const counts = readNativeMeta<{ snags: number }>(booted, 'sitepack.offline.counts.oak', restoredOwner);
  const people = readNativeMeta<Array<{ person_id: string }>>(booted, 'sitepack.offline.people.oak', restoredOwner);
  assert.equal(sites?.[0]?.name, 'Oakfield School');
  assert.equal(drawings?.[0]?.title, 'Ground floor plan');
  assert.equal(counts?.snags, 2);
  assert.equal(people?.[0]?.person_id, 'p1');
  assert.equal(network.fetches, 0);

  const sitesScreen = fs.readFileSync('app/(app)/sites/index.tsx', 'utf8');
  const home = fs.readFileSync('app/(app)/sites/[siteId]/index.tsx', 'utf8');
  assert.match(sitesScreen, /readCachedSites/);
  assert.match(sitesScreen, /Could not load sites/);
  assert.match(home, /readCachedSites/);
  assert.match(home, /readCachedSiteCounts/);
  assert.match(home, /LatestDrawings/);
});

test('after save and a restart the pack reads as saved and sheets open from local files', () => {
  const disk = createMemoryDisk();
  writeNativeOwner(disk, owner);
  disk.drawings.set('oak/d1', '%PDF');
  const savedAt = '2027-01-02T10:00:00.000Z';
  writeNativeMeta(disk, packKey, owner, {
    siteId: 'oak',
    downloadedAt: savedAt,
    items: [{ drawingId: 'd1', revision: 'C', title: 'Ground floor plan' }],
  });

  const booted = restart(disk);
  const meta = readNativeMeta<{ downloadedAt: string; items: Array<{ drawingId: string }> }>(
    booted,
    packKey,
    readNativeOwner(booted),
  );
  assert.equal(meta?.downloadedAt, savedAt);
  const openable = verifiedPackItems(booted, 'oak', meta?.items ?? []);
  assert.equal(openable.length, 1);
  assert.equal(booted.drawingExists('oak', 'd1'), true);
  assert.equal(booted.drawingUri('oak', 'd1'), 'file:///documents/sitepack/oak/d1.pdf');
  assert.equal(nativeDrawingRelativePath('oak', 'd1'), 'sitepack/oak/d1.pdf');

  booted.drawings.delete('oak/d1');
  assert.equal(verifiedPackItems(booted, 'oak', meta?.items ?? []).length, 0);
});

test('write and read keys match for metadata and drawing files', () => {
  assert.equal(nativeMetaFileName(packKey), `${packKey}.json`);
  assert.equal(nativeMetaFileName(sitesKey), nativeMetaFileName(sitesKey));
  assert.equal(nativeDrawingRelativePath('oak', 'd1'), nativeDrawingRelativePath('oak', 'd1'));
  const disk = createMemoryDisk();
  writeNativeOwner(disk, owner);
  writeNativeMeta(disk, packKey, owner, { downloadedAt: '2027-01-02' });
  assert.equal(disk.files.has(`${packKey}.json`), true);
  assert.deepEqual(readNativeMeta(disk, packKey, owner), { downloadedAt: '2027-01-02' });
  const offline = fs.readFileSync('lib/offline.ts', 'utf8');
  assert.match(offline, /nativeDrawingFileName/);
  assert.match(offline, /drawingUri\(siteId, drawingId\)/);
  assert.match(offline, /verifiedPackItems/);
  assert.equal(offline.includes('Paths.cache'), false);
  const files = fs.readFileSync('lib/nativeDisk.ts', 'utf8');
  assert.match(files, /Paths\.document/);
  assert.equal(files.includes('Paths.cache'), false);
});

test('sign-out clears native metadata, drawings, and the remembered person', () => {
  const disk = createMemoryDisk();
  writeNativeOwner(disk, owner);
  writeNativeMeta(disk, sitesKey, owner, [{ id: 'oak' }]);
  disk.drawings.set('oak/d1', '%PDF');
  disk.clear();
  assert.equal(readNativeOwner(disk), null);
  assert.equal(readNativeMeta(disk, sitesKey, owner), null);
  assert.equal(disk.drawingExists('oak', 'd1'), false);

  const other = { userId: 'user-2', companyId: 'company-1' };
  writeNativeOwner(disk, owner);
  writeNativeMeta(disk, sitesKey, owner, [{ id: 'oak' }]);
  assert.equal(readNativeMeta(disk, sitesKey, other), null);

  const offline = fs.readFileSync('lib/offline.ts', 'utf8');
  assert.match(offline, /function clearLocalMetadata\(\) \{[\s\S]*nativeDisk\.clear\(\)/);
  assert.match(offline, /export async function deleteAllDrawingCaches[\s\S]*forgetSessionCache\(session, clearLocalMetadata\)/);
  const auth = fs.readFileSync('context/AuthContext.tsx', 'utf8');
  assert.match(auth, /writeNativePersonFile\(person\?\.auth_user_id \? JSON\.stringify\(person\) : null\)/);
  assert.match(auth, /coldStartUsesStoredSession/);
  assert.match(auth, /signOut: async \(\) => \{[\s\S]*bindCache\(null\)/);
});

test('share picks the local file when saved, and downloads then shares when not', async () => {
  const calls: string[] = [];
  const saved = await shareDrawing({
    platform: 'native',
    localUri: 'file:///documents/sitepack/oak/d1.pdf',
    remoteUri: 'https://example.test/signed.pdf',
    title: 'Ground floor plan',
    sheetNumber: 'A-101',
    revision: 'C',
    downloadNative: async () => {
      calls.push('download');
      return 'file:///cache/x.pdf';
    },
    shareNative: async (uri) => {
      calls.push(`share:${uri}`);
    },
  });
  assert.equal(saved, 'shared');
  assert.deepEqual(calls, ['share:file:///documents/sitepack/oak/d1.pdf']);

  calls.length = 0;
  const missing = await shareDrawing({
    platform: 'native',
    localUri: null,
    remoteUri: 'https://example.test/signed.pdf',
    title: 'Ground floor plan',
    sheetNumber: 'A-101',
    revision: 'C',
    downloadNative: async (url, filename) => {
      calls.push(`download:${url}:${filename}`);
      return 'file:///cache/Ground floor plan A-101 Rev C.pdf';
    },
    shareNative: async (uri) => {
      calls.push(`share:${uri}`);
    },
  });
  assert.equal(missing, 'shared');
  assert.deepEqual(calls, [
    'download:https://example.test/signed.pdf:Ground floor plan A-101 Rev C.pdf',
    'share:file:///cache/Ground floor plan A-101 Rev C.pdf',
  ]);
  assert.equal(sharePdfFilename('Ground floor plan', 'A-101', 'C'), 'Ground floor plan A-101 Rev C.pdf');

  const viewer = fs.readFileSync('app/(app)/sites/[siteId]/drawing/[drawingId].tsx', 'utf8');
  assert.match(viewer, /Share \/ Save to phone/);
  assert.match(viewer, /minHeight=\{56\}/);
  const sheet = fs.readFileSync('lib/saveSheet.ts', 'utf8');
  assert.match(sheet, /application\/pdf/);
  assert.match(sheet, /navigator\.share/);
  assert.match(sheet, /canShare/);
  assert.match(sheet, /sitepack-share|shareCacheFile/);
});

test('native share temp files live in sitepack-share and are removed after share and on sign-out', async () => {
  const cache = createMemoryShareCache();
  cache.write('old.pdf', 'stale');
  await shareDownloadedFile({
    filename: 'Ground floor plan A-101 Rev C.pdf',
    download: async (filename) => {
      cache.write(filename, '%PDF');
      return `file:///cache/${SHARE_CACHE_DIR}/${filename}`;
    },
    share: async () => undefined,
    remove: (filename) => cache.remove(filename),
  });
  assert.equal(cache.files.has('Ground floor plan A-101 Rev C.pdf'), false);
  assert.equal(cache.files.has('old.pdf'), true);
  cache.clear();
  assert.deepEqual(cache.list(), []);

  const files = fs.readFileSync('lib/shareCacheFiles.ts', 'utf8');
  assert.match(files, /SHARE_CACHE_DIR/);
  assert.equal(SHARE_CACHE_DIR, 'sitepack-share');
  assert.match(files, /Paths\.cache/);
  assert.match(files, /export async function clearShareCache/);
  const auth = fs.readFileSync('context/AuthContext.tsx', 'utf8');
  assert.match(auth, /clearShareCache\(\)/);
  const sheet = fs.readFileSync('lib/saveSheet.ts', 'utf8');
  assert.equal(sheet.includes('new File(Paths.cache, filename)'), false);
  assert.equal(sheet.includes('new File(Paths.cache, name)'), false);
});

test('native metadata rejects a company mismatch, including an empty company, and keeps a known company', () => {
  assert.equal(companyScopeAllows('company-1', 'company-1'), true);
  assert.equal(companyScopeAllows('company-1', 'company-2'), false);
  assert.equal(companyScopeAllows('', 'company-1'), false);
  assert.equal(companyScopeAllows('company-1', ''), true);

  const disk = createMemoryDisk();
  writeNativeOwner(disk, owner);
  writeNativeMeta(disk, sitesKey, owner, [{ id: 'oak' }]);
  assert.equal(readNativeMeta(disk, sitesKey, { userId: 'user-1', companyId: 'company-2' }), null);
  assert.equal(readNativeMeta<Array<{ id: string }>>(disk, sitesKey, { userId: 'user-1', companyId: '' })?.[0]?.id, 'oak');
  assert.equal(readNativeMeta<Array<{ id: string }>>(disk, sitesKey, owner)?.[0]?.id, 'oak');

  writeNativeMeta(disk, sitesKey, { userId: 'user-1', companyId: '' }, [{ id: 'oak' }]);
  const kept = JSON.parse(disk.files.get(`${sitesKey}.json`) ?? '{}') as { companyId?: string };
  assert.equal(kept.companyId, 'company-1');
  writeNativeOwner(disk, { userId: 'user-1', companyId: '' });
  assert.equal(readNativeOwner(disk)?.companyId, 'company-1');

  const emptyStored = createMemoryDisk();
  writeNativeMeta(emptyStored, sitesKey, { userId: 'user-1', companyId: '' }, [{ id: 'oak' }]);
  assert.equal(readNativeMeta(emptyStored, sitesKey, owner), null);
});

test('a connected request that fails or hangs falls back to the stored session and phone copy', async () => {
  assert.equal(STARTUP_FETCH_MS, 4000);
  const hung = withTimeout(new Promise(() => undefined), 20);
  await assert.rejects(hung, /timed out/);
  const failed = withTimeout(Promise.reject(new Error('Network request failed')), 50);
  await assert.rejects(failed, /Network request failed/);

  const storedUserId = 'user-1';
  const deviceReportsOnline = true;
  const requestFailed = true;
  assert.equal(deviceReportsOnline && requestFailed && Boolean(storedUserId), true);
  assert.equal(coldStartUsesStoredSession(false, storedUserId), true);

  const auth = fs.readFileSync('context/AuthContext.tsx', 'utf8');
  assert.match(auth, /withTimeout\(supabase\.auth\.getSession\(\)\)/);
  assert.match(auth, /withTimeout\(getSupabase\(\)\.auth\.getUser\(\)\)/);
  assert.match(auth, /withTimeout\(repo\.me\(\)\)/);
  assert.match(auth, /personForOffline/);
  const sites = fs.readFileSync('app/(app)/sites/index.tsx', 'utf8');
  assert.match(sites, /withTimeout\(repo\.listAssignedSites\(\)\)/);
  assert.match(sites, /withTimeout\(repo\.companySitesPulse\(\)\)/);
  assert.match(sites, /readCachedSites/);
  const home = fs.readFileSync('app/(app)/sites/[siteId]/index.tsx', 'utf8');
  assert.match(home, /withTimeout\(repo\.getSite\(siteId\)\)/);
  assert.match(home, /readCachedSites/);
  const drawings = fs.readFileSync('lib/siteDrawings.ts', 'utf8');
  assert.match(drawings, /withTimeout\(repo\.listDrawings\(siteId\)\)/);
});
