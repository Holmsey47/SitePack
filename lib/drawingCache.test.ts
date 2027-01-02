import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  drawingCachePath,
  drawingCacheUrl,
  matchDrawingCacheEntry,
  preferPhoneCopy,
  stripSearch,
} from './drawingCache.ts';

test('write and read use the same canonical key, and a signed URL query is ignored', () => {
  const write = drawingCacheUrl('draw-1', 'C');
  const read = drawingCacheUrl('draw-1', 'C');
  assert.equal(write, read);
  assert.equal(write, 'https://sitepack.cache/offline/drawings/draw-1/C.pdf');
  assert.equal(drawingCachePath('draw-1', 'C'), '/offline/drawings/draw-1/C.pdf');
  assert.notEqual(drawingCacheUrl('draw-1', 'C'), drawingCacheUrl('draw-1', 'D'));
  const signed =
    'https://example.supabase.co/storage/v1/object/sign/drawings/a.pdf?token=abc&download=1';
  assert.equal(stripSearch(signed).includes('token='), false);
  assert.equal(
    matchDrawingCacheEntry([{ url: `${write}?token=session-2` }], 'draw-1', 'C')?.url.includes('draw-1'),
    true,
  );
  assert.equal(drawingCacheUrl('draw-1', 'C').includes('token'), false);
});

test('offline read falls back to the phone copy and does not need a signed URL', () => {
  const canonical = drawingCacheUrl('draw-1', 'C');
  assert.equal(preferPhoneCopy(false, true), true);
  assert.equal(preferPhoneCopy(true, true), false);
  assert.equal(preferPhoneCopy(false, false), false);
  assert.equal(matchDrawingCacheEntry([{ url: canonical }], 'draw-1', 'C')?.url, canonical);
  assert.equal(matchDrawingCacheEntry([{ url: 'draw-1' }], 'draw-1', 'C')?.url, 'draw-1');
  assert.equal(matchDrawingCacheEntry([], 'draw-1', 'C'), null);

  const offline = fs.readFileSync('lib/offline.ts', 'utf8');
  assert.match(offline, /drawingCacheRequest/);
  assert.match(offline, /cache\.put\(\s*drawingCacheRequest/);
  assert.match(offline, /cache\.match\(\s*url/);
  assert.match(offline, /drawingCacheUrl/);
  assert.equal(offline.includes('cache.put(item.drawing_id'), false);
  assert.match(offline, /cache\.match\(drawingId, matchOptions\)/);
  assert.match(offline, /ignoreSearch:\s*true/);

  const viewer = fs.readFileSync('app/(app)/sites/[siteId]/drawing/[drawingId].tsx', 'utf8');
  assert.match(viewer, /deviceIsOnline/);
  assert.match(viewer, /localDrawingUri/);
  assert.match(viewer, /preferPhoneCopy|!online/);
});

test('pdf.js cache keys are fixed and the viewer reads them before the network', () => {
  const pdfjs = fs.readFileSync('lib/pdfjsCache.ts', 'utf8');
  assert.match(pdfjs, /sitepack-pdfjs/);
  assert.match(pdfjs, /https:\/\/sitepack\.cache\/offline\/pdfjs\/pdf\.min\.pdfjs/);
  assert.match(pdfjs, /https:\/\/sitepack\.cache\/offline\/pdfjs\/pdf\.worker\.min\.pdfjs/);
  const sheet = fs.readFileSync('lib/sheetDocument.ts', 'utf8');
  assert.match(sheet, /loadPdfjsSource/);
  assert.match(sheet, /sitepack\.cache/);
  assert.match(sheet, /uri\.startsWith\('blob:'\)/);
  assert.doesNotMatch(sheet, /fetch\(uri\)[\s\S]*blob:/);
  const offlineRead = fs.readFileSync('lib/offline.ts', 'utf8');
  assert.equal(offlineRead.includes('createObjectURL'), false);
  const offline = fs.readFileSync('lib/offline.ts', 'utf8');
  assert.match(offline, /cachePdfjsAssets/);
  const viewer = fs.readFileSync('app/(app)/sites/[siteId]/drawing/[drawingId].tsx', 'utf8');
  assert.match(viewer, /if \(!online\)/);
  assert.match(viewer, /readOfflineDrawing/);
  const drawings = fs.readFileSync('app/(app)/sites/[siteId]/drawings.tsx', 'utf8');
  assert.match(drawings, /readOfflineSiteDrawings/);
  const invite = fs.readFileSync('app/(app)/sites/[siteId]/invite-code.tsx', 'utf8');
  assert.match(invite, /Making a new join code stops the old link and code working/);
});

test('the service worker caches the shell and leaves drawing packs and Supabase alone', () => {
  const writer = fs.readFileSync('scripts/write-sw.mjs', 'utf8');
  assert.match(writer, /sitepack-shell-/);
  assert.match(writer, /sitepack-drawings/);
  assert.match(writer, /supabase\.co/);
  assert.match(writer, /storage\/v1/);
  assert.doesNotMatch(writer, /caches\.delete\('sitepack-drawings'\)/);
  const layout = fs.readFileSync('app/_layout.tsx', 'utf8');
  assert.match(layout, /serviceWorker\.register\('\/sw\.js'\)/);
  const exported = fs.readFileSync('scripts/export-web.mjs', 'utf8');
  assert.match(exported, /write-sw\.mjs/);
  assert.ok(exported.indexOf('vendor_modules') < exported.indexOf('write-sw.mjs'));
  const pdfjs = fs.readFileSync('lib/pdfjsCache.ts', 'utf8');
  assert.match(pdfjs, /file:/);
  assert.match(pdfjs, /content:/);
  assert.match(pdfjs, /new File\(uri\)\.text\(\)/);
  const offline = fs.readFileSync('lib/offline.ts', 'utf8');
  assert.match(offline, /caches\.delete\('sitepack-pdfjs'\)/);
  const sheet = fs.readFileSync('lib/sheetHtml.ts', 'utf8');
  assert.match(sheet, /disableWorker = true/);
});

