import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  JOB_HOME_TILES,
  JOB_TILE_MIN_HEIGHT,
  jobTileColumns,
  jobTileSpansRow,
  ownerOrManager,
  visibleJobTiles,
  type JobTile,
} from './jobHome.ts';

test('job home ships five tiles in order, drawings first', () => {
  assert.deepEqual(
    JOB_HOME_TILES.map((tile) => tile.label),
    ['Drawings', 'Snags', 'Variations', 'Requests', 'Induction & RAMS'],
  );
  assert.equal(JOB_HOME_TILES[0]?.route('oak'), '/sites/oak/drawings');
  assert.equal(JOB_TILE_MIN_HEIGHT >= 120, true);
  assert.equal(jobTileColumns(390), 2);
  assert.equal(jobTileColumns(960), 4);
  assert.equal(jobTileColumns(1440), 4);
  assert.equal(jobTileSpansRow(4, 5), true);
  assert.equal(jobTileSpansRow(3, 5), false);
  assert.equal(jobTileSpansRow(3, 4), false);
  assert.equal(jobTileSpansRow(4, 5, 3), false);
  assert.equal(jobTileSpansRow(4, 5, 4), true);
});

test('a dummy owner or site-manager tile is hidden for an operative', () => {
  const dummy: JobTile = {
    id: 'materials',
    label: 'Materials',
    icon: 'inventory_2',
    route: (siteId) => `/sites/${siteId}/materials`,
    countSource: null,
    visibleFor: ownerOrManager,
  };
  const tiles = [...JOB_HOME_TILES, dummy];
  assert.equal(
    visibleJobTiles('operative', tiles).some((tile) => tile.id === 'materials'),
    false,
  );
  assert.equal(
    visibleJobTiles('cm', tiles).some((tile) => tile.id === 'materials'),
    true,
  );
  assert.equal(
    visibleJobTiles('owner', tiles).some((tile) => tile.id === 'materials'),
    true,
  );
  assert.deepEqual(
    visibleJobTiles('operative').map((tile) => tile.id),
    ['drawings', 'snags', 'variations', 'requests', 'documents'],
  );
});

test('job home has tiles and no search, and Drawings owns search', () => {
  const home = fs.readFileSync('app/(app)/sites/[siteId]/index.tsx', 'utf8');
  const drawings = fs.readFileSync('app/(app)/sites/[siteId]/drawings.tsx', 'utf8');
  assert.equal(home.includes('Search drawings'), false);
  assert.equal(home.includes('SearchField'), false);
  assert.match(home, /JobTiles/);
  assert.match(home, /visibleJobTiles/);
  assert.equal(home.includes('SiteBar'), false);
  assert.equal(home.includes('SectionLabel>Drawings'), false);
  assert.match(home, /siteBarCounts/);
  assert.match(home, /PeoplePill/);
  assert.match(drawings, /packFolders/);
  assert.equal(drawings.includes('textStyle.display'), false);
  assert.match(drawings, /Search drawings/);
  assert.match(drawings, /searchCurrentDrawings/);
  assert.match(drawings, /searching && results/);
  assert.match(drawings, /RevBadge/);
  assert.match(home, /LatestDrawings/);
  assert.match(home, /recentCurrentDrawings/);
  assert.equal(home.includes('Recent drawings'), false);
  assert.equal(drawings.includes('SectionLabel>Drawings'), false);
  assert.equal(drawings.includes('phoneRows.map'), false);
  assert.match(drawings, /Update saved drawings/);
  assert.match(drawings, /Save drawings for offline/);
  assert.match(drawings, /Saved inside SitePack. Open them here with no signal./);
  assert.match(drawings, /Saved for offline/);
  assert.match(drawings, /On this phone/);
  const layout = fs.readFileSync('app/(app)/_layout.tsx', 'utf8');
  assert.match(layout, /sites\/\[siteId\]\/drawings/);
  const barUses = ['app/(app)/sites/[siteId]/index.tsx', 'app/(app)/sites/[siteId]/drawings.tsx']
    .map((path) => fs.readFileSync(path, 'utf8'))
    .join('\n');
  assert.equal(barUses.includes('<SiteBar'), false);
});
