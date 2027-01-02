import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  JOB_HOME_PHONE_HEIGHT,
  JOB_TILE_MIN_HEIGHT,
  jobHomeClosedContentHeight,
  jobHomeClosedFitsPhone,
} from './jobHome.ts';
import {
  LATEST_DRAWINGS_OPEN_KEY,
  readLatestDrawingsOpen,
  writeLatestDrawingsOpen,
} from './latestDrawings.ts';

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
}

test('Latest drawings starts closed and remembers the toggle', () => {
  const previous = globalThis.localStorage;
  globalThis.localStorage = memoryStorage() as Storage;
  try {
    assert.equal(readLatestDrawingsOpen(), false);
    writeLatestDrawingsOpen(true);
    assert.equal(globalThis.localStorage.getItem(LATEST_DRAWINGS_OPEN_KEY), '1');
    assert.equal(readLatestDrawingsOpen(), true);
    writeLatestDrawingsOpen(false);
    assert.equal(readLatestDrawingsOpen(), false);
  } finally {
    globalThis.localStorage = previous;
  }
});

test('closed Latest drawings fits name, bar and five tiles on 360x740', () => {
  assert.equal(JOB_TILE_MIN_HEIGHT, 120);
  assert.equal(jobHomeClosedContentHeight(1), 578);
  assert.equal(jobHomeClosedContentHeight(2), 612);
  assert.equal(jobHomeClosedFitsPhone(1), true);
  assert.equal(jobHomeClosedFitsPhone(2), true);
  assert.equal(jobHomeClosedContentHeight(2) < JOB_HOME_PHONE_HEIGHT, true);
  const home = fs.readFileSync('app/(app)/sites/[siteId]/index.tsx', 'utf8');
  assert.equal(home.includes('Search drawings'), false);
  const bar = fs.readFileSync('components/latest-drawings.tsx', 'utf8');
  assert.match(home, /LatestDrawings/);
  assert.equal(home.includes('Recent drawings'), false);
  assert.match(bar, /Latest drawings/);
  assert.match(bar, /accessibilityRole="button"/);
  assert.match(bar, /accessibilityState=\{\{ expanded: open \}\}/);
  assert.match(bar, /readLatestDrawingsOpen/);
  assert.match(bar, /writeLatestDrawingsOpen/);
  assert.match(bar, /LATEST_ROW_HEIGHT/);
  assert.match(bar, /numberOfLines=\{1\}/);
});
