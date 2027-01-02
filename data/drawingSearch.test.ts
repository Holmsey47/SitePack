import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { drawingsFromPackItems } from '../lib/offlinePack.ts';
import { packFolders } from './folders.ts';
import {
  SEARCH_RESULT_CAP,
  recentCurrentDrawings,
  revisionMatchesToken,
  searchCapLine,
  searchCurrentDrawings,
  searchEmptyLine,
} from './drawingSearch.ts';
import type { Drawing } from './types.ts';

function drawing(partial: Partial<Drawing> & Pick<Drawing, 'id' | 'title' | 'revision'>): Drawing {
  return {
    site_id: 'site',
    sheet_number: null,
    dated: null,
    is_current: true,
    supersedes_id: null,
    storage_path: 'x',
    file_size_bytes: 4,
    content_type: 'application/pdf',
    uploaded_by: null,
    created_at: '',
    updated_at: '',
    folder: 'Set out plans',
    level: null,
    ...partial,
  };
}

function pack400(): Drawing[] {
  const folders = ['Set out plans', 'Ceilings', 'Partitions', 'M&E', 'Elevations', 'Sections', 'Site layout'];
  const rows: Drawing[] = [];
  for (let index = 0; index < 400; index += 1) {
    rows.push(
      drawing({
        id: `d${index}`,
        title: index === 0 ? 'Level 2 Plan' : index === 1 ? 'Level 2 Ceilings' : `Sheet ${index}`,
        sheet_number: index === 0 ? 'A-101' : index === 1 ? 'C-201' : `W-${index}`,
        revision: index === 0 || index === 1 ? 'D' : 'A',
        folder: folders[index % folders.length] ?? 'Other',
        level: index === 0 || index === 1 ? 'L2' : null,
      }),
    );
  }
  rows.push(
    drawing({
      id: 'old',
      title: 'Level 2 Plan',
      sheet_number: 'A-101',
      revision: 'C',
      is_current: false,
      folder: 'Set out plans',
      level: 'L2',
    }),
  );
  return rows;
}

test('search finds current sheets by number, revision, title and level', () => {
  const rows = pack400();
  assert.equal(packFolders(rows).length, 7);
  const bySheet = searchCurrentDrawings(rows, 'a-101');
  assert.equal(bySheet.hits.length, 1);
  assert.equal(bySheet.hits[0]?.drawing.id, 'd0');
  assert.equal(bySheet.hits[0]?.drawing.revision, 'D');
  const byRev = searchCurrentDrawings(
    [
      ...rows,
      drawing({
        id: 'yard',
        title: 'Compound Layout',
        sheet_number: 'Y-01',
        revision: 'A',
        folder: 'Other',
      }),
    ],
    'rev d',
  );
  assert.equal(byRev.hits.every((hit) => hit.drawing.is_current), true);
  assert.equal(byRev.hits.every((hit) => hit.drawing.revision === 'D'), true);
  assert.equal(byRev.hits.some((hit) => hit.drawing.id === 'd0'), true);
  assert.equal(byRev.hits.some((hit) => hit.drawing.id === 'yard'), false);
  assert.equal(byRev.hits.some((hit) => hit.drawing.id === 'old'), false);
  assert.equal(revisionMatchesToken('D', 'd'), true);
  assert.equal(revisionMatchesToken('AD', 'd'), false);
  const letter = searchCurrentDrawings(
    [
      drawing({
        id: 'yard',
        title: 'Compound Layout',
        sheet_number: 'Y-01',
        revision: 'A',
        folder: 'Other',
      }),
    ],
    'd',
  );
  assert.equal(letter.hits.some((hit) => hit.drawing.id === 'yard'), true);
  const ceil = searchCurrentDrawings(rows, 'ceil');
  assert.equal(ceil.hits.some((hit) => hit.drawing.title === 'Level 2 Ceilings'), true);
  const level = searchCurrentDrawings(rows, 'L2');
  assert.equal(level.hits.some((hit) => hit.drawing.id === 'd0'), true);
  const both = searchCurrentDrawings(rows, 'l2 ceil');
  assert.equal(both.hits.length, 1);
  assert.equal(both.hits[0]?.drawing.title, 'Level 2 Ceilings');
  assert.equal(both.hits[0]?.line.includes('C-201'), true);
  assert.equal(both.hits[0]?.drawing.revision, 'D');
  assert.equal(both.hits[0]?.line.includes('Rev D'), false);
  assert.equal(both.hits[0]?.line.includes('Ceilings'), true);
  assert.equal(both.hits[0]?.line.includes('L2'), true);
  assert.equal(searchCurrentDrawings(rows, 'zzz').hits.length, 0);
  assert.equal(searchEmptyLine('zzz'), 'No drawings match "zzz"');
});

test('search never returns a superseded sheet and caps at 50', () => {
  const rows = pack400();
  const allA = searchCurrentDrawings(rows, 'a');
  assert.equal(allA.hits.length, SEARCH_RESULT_CAP);
  assert.equal(allA.total > 50, true);
  assert.equal(allA.capped, true);
  assert.equal(searchCapLine(50, allA.total), `Showing 50 of ${allA.total}. Keep typing to narrow it down.`);
  assert.equal(
    searchCurrentDrawings(rows, 'a-101').hits.some((hit) => hit.drawing.revision === 'C'),
    false,
  );
});

test('latest drawings are the newest current sheets, capped at 3', () => {
  const rows = [
    drawing({ id: 'old', title: 'Old', revision: 'A', is_current: false, updated_at: '2026-12-01T00:00:00.000Z' }),
    drawing({ id: 'a', title: 'A', revision: 'A', updated_at: '2026-10-01T00:00:00.000Z' }),
    drawing({ id: 'b', title: 'B', revision: 'B', updated_at: '2026-11-01T00:00:00.000Z' }),
    drawing({ id: 'c', title: 'C', revision: 'C', updated_at: '2026-12-02T00:00:00.000Z' }),
    drawing({ id: 'd', title: 'D', revision: 'D', updated_at: '2026-12-03T00:00:00.000Z' }),
    drawing({ id: 'e', title: 'E', revision: 'A', updated_at: '2026-09-01T00:00:00.000Z' }),
  ];
  const recent = recentCurrentDrawings(rows);
  assert.deepEqual(
    recent.map((row) => row.id),
    ['d', 'c', 'b'],
  );
  assert.equal(recent.length, 3);
  assert.equal(recent.some((row) => row.id === 'old'), false);
  assert.equal(recentCurrentDrawings([]).length, 0);
});

test('offline pack items rebuild current drawings for folder and search', () => {
  const drawings = drawingsFromPackItems('warehouse', [
    {
      drawingId: 'd0',
      title: 'Level 2 Plan',
      revision: 'D',
      fileSizeBytes: 4,
      level: 'L2',
      sheetNumber: 'A-101',
      folder: 'Set out plans',
    },
    {
      drawingId: 'd1',
      title: 'Level 2 Ceilings',
      revision: 'D',
      fileSizeBytes: 4,
      level: 'L2',
      sheetNumber: 'C-201',
      folder: 'Ceilings',
    },
  ]);
  assert.equal(drawings.every((row) => row.is_current), true);
  assert.deepEqual(
    packFolders(drawings).map((folder) => folder.name),
    ['Set out plans', 'Ceilings'],
  );
  const hit = searchCurrentDrawings(drawings, 'l2 ceil');
  assert.equal(hit.hits[0]?.drawing.id, 'd1');
});

test('Drawings search replaces the folder list and Job home has no search box', () => {
  const drawings = fs.readFileSync('app/(app)/sites/[siteId]/drawings.tsx', 'utf8');
  const home = fs.readFileSync('app/(app)/sites/[siteId]/index.tsx', 'utf8');
  assert.equal(home.includes('Search drawings'), false);
  assert.match(drawings, /placeholder="Search drawings"/);
  const searchAt = drawings.indexOf('SearchField');
  const metaAt = drawings.indexOf('site.address_line');
  const foldersAt = drawings.indexOf('SectionLabel>Folders');
  assert.equal(searchAt > 0 && searchAt < metaAt && metaAt < foldersAt, true);
  assert.match(drawings, /searching && results \?/);
  assert.match(drawings, /packFolders/);
});
