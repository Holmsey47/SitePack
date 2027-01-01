import assert from 'node:assert/strict';
import test from 'node:test';
import { drawingsFromPackItems } from '../lib/offlinePack.ts';
import { packFolders } from './folders.ts';
import {
  SEARCH_RESULT_CAP,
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
  const ceil = searchCurrentDrawings(rows, 'ceil');
  assert.equal(ceil.hits.some((hit) => hit.drawing.title === 'Level 2 Ceilings'), true);
  const level = searchCurrentDrawings(rows, 'L2');
  assert.equal(level.hits.some((hit) => hit.drawing.id === 'd0'), true);
  const both = searchCurrentDrawings(rows, 'l2 ceil');
  assert.equal(both.hits.length, 1);
  assert.equal(both.hits[0]?.drawing.title, 'Level 2 Ceilings');
  assert.equal(both.hits[0]?.line.includes('C-201'), true);
  assert.equal(both.hits[0]?.line.includes('Rev D'), true);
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
