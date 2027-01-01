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
  assert.match(offline, /cache\.match\(\s*drawingCacheRequest/);
  assert.equal(offline.includes('cache.put(item.drawing_id'), false);
  assert.equal(offline.includes('cache.match(drawingId)'), false);
  assert.match(offline, /ignoreSearch:\s*true/);

  const viewer = fs.readFileSync('app/(app)/sites/[siteId]/drawing/[drawingId].tsx', 'utf8');
  assert.match(viewer, /deviceIsOnline/);
  assert.match(viewer, /localDrawingUri/);
  assert.match(viewer, /preferPhoneCopy|!online/);
});
