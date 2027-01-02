import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { zipSync, strToU8 } from 'fflate';
import {
  buildDrawingQueue,
  nextRevision,
  parseDrawingFileName,
  shouldSkipDrawingPath,
  skippedFilesNote,
} from './bulkDrawingParser.ts';
import {
  batchHasBlockingIssues,
  crossFolderPrompt,
  matchQueuedDrawings,
  replaceIdForUpload,
  showCrossFolderPrompt,
} from './bulkDrawingMatch.ts';
import { collectDrawingQueue } from './bulkDrawingCollect.ts';
import { hasPdfMagic } from './pdfMagic.ts';
import { extractDrawingZip, zipPathIsUnsafe } from './bulkDrawingZip.ts';
import type { Drawing } from '../data/types.ts';

const PDF = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0x45, 0x4f, 0x46]);
const NOT_PDF = Uint8Array.from([0x00, 0x01, 0x02, 0x03, 0x04]);
const SCOPE = { folder: 'Set out plans', level: '' };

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

test('filename parsing strips the extension, underscores, and extra spaces', () => {
  const parsed = parseDrawingFileName('Ground_Floor__GA.pdf');
  assert.equal(parsed.title, 'Ground Floor GA');
  assert.equal(parsed.revision, null);
  assert.equal(parsed.revisionFromName, false);
});

test('revision suffixes strip so Rev A and Rev B share a base title', () => {
  const a = parseDrawingFileName('Ground Floor GA Rev A.pdf');
  const b = parseDrawingFileName('Ground Floor GA Rev B.pdf');
  const dashed = parseDrawingFileName('Ground Floor GA Rev-02.pdf');
  const under = parseDrawingFileName('Ground_Floor_GA_Rev_C.pdf');
  const paren = parseDrawingFileName('Ground Floor GA (Rev B).pdf');
  const r01 = parseDrawingFileName('Ground Floor GA R01.pdf');
  const p02 = parseDrawingFileName('Ceilings P02.PDF');
  assert.equal(a.title, 'Ground Floor GA');
  assert.equal(b.title, 'Ground Floor GA');
  assert.equal(a.revision, 'A');
  assert.equal(b.revision, 'B');
  assert.equal(dashed.revision, '02');
  assert.equal(under.title, 'Ground Floor GA');
  assert.equal(under.revision, 'C');
  assert.equal(paren.revision, 'B');
  assert.equal(r01.revision, 'R01');
  assert.equal(p02.title, 'Ceilings');
  assert.equal(p02.revision, 'P02');
  assert.equal(a.revisionFromName, true);
});

test('revision tokens anywhere in the name are stripped from the title', () => {
  const middle = parseDrawingFileName('A-101 Rev D Level 2 Plan.pdf');
  const start = parseDrawingFileName('Rev D Level 2 Plan.pdf');
  const dotted = parseDrawingFileName('Level 2 Plan Rev. D.pdf');
  const glued = parseDrawingFileName('Level 2 Plan RevD.pdf');
  const spaced = parseDrawingFileName('Level  2   Plan  Rev.  D.pdf');
  const r3 = parseDrawingFileName('Roof Plan R3.pdf');
  const c2 = parseDrawingFileName('Ceilings C2.pdf');
  const none = parseDrawingFileName('Roof Plan.pdf');
  const sheetR = parseDrawingFileName('R-201 Ground Floor GA.pdf');
  assert.equal(middle.sheetNumber, 'A-101');
  assert.equal(middle.revision, 'D');
  assert.equal(middle.title, 'Level 2 Plan');
  assert.equal(start.revision, 'D');
  assert.equal(start.title, 'Level 2 Plan');
  assert.equal(dotted.revision, 'D');
  assert.equal(glued.revision, 'D');
  assert.equal(spaced.title, 'Level 2 Plan');
  assert.equal(spaced.revision, 'D');
  assert.equal(r3.revision, 'R3');
  assert.equal(c2.revision, 'C2');
  assert.equal(none.revision, null);
  assert.equal(none.title, 'Roof Plan');
  assert.equal(sheetR.sheetNumber, 'R-201');
  assert.equal(sheetR.revision, null);
  assert.equal(sheetR.title, 'Ground Floor GA');
});

test('a sheet number after the title is kept apart from the title', () => {
  const parsed = parseDrawingFileName('Level 2 Plan A-101 Rev D.pdf');
  assert.equal(parsed.sheetNumber, 'A-101');
  assert.equal(parsed.title, 'Level 2 Plan');
  assert.equal(parsed.revision, 'D');
});

test('a leading sheet number is kept apart from the title', () => {
  const parsed = parseDrawingFileName('A-101 Ground Floor GA Rev A.pdf');
  assert.equal(parsed.sheetNumber, 'A-101');
  assert.equal(parsed.title, 'Ground Floor GA');
  assert.equal(parsed.revision, 'A');
});

test('dotfiles, AppleDouble, Mac folders, and non-PDFs are skipped', () => {
  assert.equal(shouldSkipDrawingPath('notes.txt'), 'Skipped a non-PDF file.');
  assert.equal(shouldSkipDrawingPath('.DS_Store'), 'Skipped a hidden file.');
  assert.equal(shouldSkipDrawingPath('._Ground Floor GA.pdf'), 'Skipped a hidden file.');
  assert.equal(shouldSkipDrawingPath('__MACOSX/Ceilings/sheet.pdf'), 'Skipped a Mac metadata folder.');
  assert.equal(shouldSkipDrawingPath('Ceilings/GF GA.pdf'), null);
  assert.equal(skippedFilesNote(12, 2), '12 PDFs ready · 2 non-PDFs skipped');
});

test('PDF magic bytes are required before a file is queued', () => {
  assert.equal(hasPdfMagic(PDF), true);
  assert.equal(hasPdfMagic(NOT_PDF), false);
  const built = buildDrawingQueue([
    { path: 'ok.pdf', bytes: PDF },
    { path: 'fake.pdf', bytes: NOT_PDF },
    { path: 'readme.txt', bytes: PDF },
  ]);
  assert.equal(built.files.length, 1);
  assert.equal(built.files[0]?.title, 'ok');
  assert.equal(built.skipped.length, 2);
});

test('a missing revision stays blank and blocks the batch', () => {
  const queued = buildDrawingQueue([{ path: 'Roof Plan.pdf', bytes: PDF }]).files;
  assert.equal(queued[0]?.revision, '');
  const matched = matchQueuedDrawings(queued, [], SCOPE);
  assert.equal(matched[0]?.needsRevision, true);
  assert.match(batchHasBlockingIssues(matched) ?? '', /revision/);
  assert.equal(nextRevision('A'), 'B');
  assert.equal(nextRevision('01'), '02');
  assert.equal(nextRevision('R01'), 'R02');
});

test('auto-supersede matches a current drawing in the same folder and bumps a repeated revision', () => {
  const queued = buildDrawingQueue([{ path: 'Ground Floor GA Rev A.pdf', bytes: PDF }]).files;
  const matched = matchQueuedDrawings(
    queued,
    [drawing({ id: 'old', title: 'ground  floor ga', revision: 'A', folder: 'Set out plans' })],
    SCOPE
  );
  assert.equal(matched[0]?.replaceDrawingId, 'old');
  assert.equal(matched[0]?.replacesRevision, 'A');
  assert.equal(matched[0]?.revision, 'B');
  assert.equal(matched[0]?.sameRevision, true);
  assert.equal(replaceIdForUpload(matched[0]!), 'old');
});

test('sheet number matches even when the stored title differs in case', () => {
  const queued = buildDrawingQueue([{ path: 'A-101 Ground Floor GA Rev C.pdf', bytes: PDF }]).files;
  const matched = matchQueuedDrawings(
    queued,
    [drawing({ id: 'sheet', title: 'GA Ground', sheet_number: 'a-101', revision: 'B', folder: 'Set out plans' })],
    SCOPE
  );
  assert.equal(matched[0]?.replaceDrawingId, 'sheet');
  assert.equal(matched[0]?.replacesRevision, 'B');
});

test('folder matching for auto-supersede ignores case', () => {
  const queued = buildDrawingQueue([{ path: 'Ground Floor GA Rev B.pdf', bytes: PDF }]).files;
  const matched = matchQueuedDrawings(
    queued,
    [drawing({ id: 'old', title: 'Ground Floor GA', revision: 'A', folder: 'Architectural' })],
    { folder: 'architectural', level: '' },
  );
  assert.equal(matched[0]?.replaceDrawingId, 'old');
  const cross = matchQueuedDrawings(
    queued,
    [drawing({ id: 'other', title: 'Ground Floor GA', revision: 'A', folder: 'Architectural' })],
    { folder: 'Ceilings', level: '' },
  );
  assert.equal(cross[0]?.replaceDrawingId, null);
  assert.equal(cross[0]?.crossFolder?.folder, 'Architectural');
});

test('a sheet in another folder is not auto-superseded', () => {
  const queued = buildDrawingQueue([{ path: 'A-101 Level 2 Plan Rev D.pdf', bytes: PDF }]).files;
  const matched = matchQueuedDrawings(
    queued,
    [
      drawing({
        id: 'gf',
        title: 'Ground Floor GA',
        sheet_number: 'A-101',
        revision: 'C',
        folder: 'Ground floor',
      }),
    ],
    SCOPE
  );
  assert.equal(matched[0]?.replaceDrawingId, null);
  assert.equal(matched[0]?.crossFolder?.id, 'gf');
  assert.equal(matched[0]?.crossFolder?.folder, 'Ground floor');
  assert.equal(replaceIdForUpload(matched[0]!), null);
  assert.equal(crossFolderPrompt(matched[0]!.crossFolder!), 'Also in Ground floor (Rev C), replace that one?');
  assert.equal(showCrossFolderPrompt({ ...matched[0]!, status: 'ready' }), true);
  assert.equal(showCrossFolderPrompt({ ...matched[0]!, status: 'uploaded' }), false);
  assert.equal(showCrossFolderPrompt({ ...matched[0]!, status: 'replaced' }), false);
});

test('a blank cross-folder revision is left out of the prompt', () => {
  assert.equal(
    crossFolderPrompt({
      id: 'x',
      folder: 'First floor',
      level: 'L2',
      revision: '  ',
      title: 'Plan',
      sheetNumber: 'A-102',
    }),
    'Also in First floor, L2, replace that one?'
  );
});

test('Needs a revision is rendered once on a bulk upload row', () => {
  const bulk = fs.readFileSync('components/bulk-upload.tsx', 'utf8');
  const hits = bulk.match(/Needs a revision/g) ?? [];
  assert.equal(hits.length, 1);
  assert.match(bulk, /crossFolderPrompt/);
  assert.match(bulk, /showCrossFolderPrompt/);
  assert.match(bulk, /row\.status === 'ready' \|\| row\.status === 'failed'/);
  assert.match(bulk, /skippedFilesNote\(rows\.length, skippedCount\)/);
});

test('an explicit tap replaces the cross-folder sheet', () => {
  const queued = buildDrawingQueue([{ path: 'A-101 Ground Floor GA Rev D.pdf', bytes: PDF }]).files;
  const current = [
    drawing({
      id: 'gf',
      title: 'Ground Floor GA',
      sheet_number: 'A-101',
      revision: 'C',
      folder: 'Ground floor',
    }),
  ];
  const declined = matchQueuedDrawings(queued, current, SCOPE);
  assert.equal(replaceIdForUpload(declined[0]!), null);
  assert.equal(declined[0]?.identityClash, true);
  const accepted = matchQueuedDrawings(queued, current, SCOPE, { [queued[0]!.id]: 'gf' });
  assert.equal(accepted[0]?.crossFolderConfirmed, true);
  assert.equal(replaceIdForUpload(accepted[0]!), 'gf');
  assert.equal(accepted[0]?.identityClash, false);
});

test('editing a confirmed row onto a different sheet drops the old confirmation', () => {
  const queued = buildDrawingQueue([{ path: 'A-101 Ground Floor GA Rev D.pdf', bytes: PDF }]).files;
  const current = [
    drawing({
      id: 'gf',
      title: 'Ground Floor GA',
      sheet_number: 'A-101',
      revision: 'C',
      folder: 'Ground floor',
    }),
    drawing({
      id: 'ff',
      title: 'First Floor GA',
      sheet_number: 'A-102',
      revision: 'B',
      folder: 'First floor',
    }),
  ];
  const confirmed = { [queued[0]!.id]: 'gf' };
  const accepted = matchQueuedDrawings(queued, current, SCOPE, confirmed);
  assert.equal(replaceIdForUpload(accepted[0]!), 'gf');

  const edited = matchQueuedDrawings(
    [{ ...queued[0]!, title: 'First Floor GA', sheetNumber: 'A-102' }],
    current,
    SCOPE,
    confirmed
  );
  assert.equal(edited[0]?.crossFolder?.id, 'ff');
  assert.equal(edited[0]?.crossFolderConfirmed, false);
  assert.equal(replaceIdForUpload(edited[0]!), null);
  assert.equal(showCrossFolderPrompt({ ...edited[0]!, status: 'ready' }), true);
});

test('duplicate base titles in one batch are flagged and block upload', () => {
  const queued = buildDrawingQueue([
    { path: 'Ground Floor GA Rev A.pdf', bytes: PDF },
    { path: 'Ground Floor GA Rev B.pdf', bytes: PDF },
  ]).files;
  const matched = matchQueuedDrawings(queued, [], SCOPE);
  assert.equal(matched.every((row) => row.duplicateInBatch), true);
  assert.match(batchHasBlockingIssues(matched) ?? '', /same title/);
});

test('a batch refuses more than 100 PDFs', () => {
  const files = Array.from({ length: 101 }, (_, index) => ({
    path: `Sheet ${index + 1} Rev A.pdf`,
    bytes: PDF,
  }));
  assert.throws(() => buildDrawingQueue(files), /100 PDFs/);
});

test('ZIP path traversal, drive prefixes, and null bytes are rejected', () => {
  assert.equal(zipPathIsUnsafe('../secret.pdf'), true);
  assert.equal(zipPathIsUnsafe('/tmp/sheet.pdf'), true);
  assert.equal(zipPathIsUnsafe('C:/drawings/sheet.pdf'), true);
  assert.equal(zipPathIsUnsafe('folder\\sheet.pdf'), true);
  assert.equal(zipPathIsUnsafe('ok/sheet.pdf'), false);
  const traversal = zipSync({ '../escape.pdf': PDF });
  assert.throws(() => extractDrawingZip(traversal), /unsafe file path/);
  const absolute = zipSync({ '/abs.pdf': PDF });
  assert.throws(() => extractDrawingZip(absolute), /unsafe file path/);
});

test('ZIP symlinks are rejected', () => {
  const linked = zipSync({
    'link.pdf': [PDF, { os: 3, attrs: (0o120777 << 16) >>> 0 }],
  });
  assert.throws(() => extractDrawingZip(linked), /symlink/);
});

test('ZIP extraction skips junk and keeps nested PDFs', () => {
  const packed = zipSync({
    'Ceilings/GF GA Rev A.pdf': PDF,
    'Ceilings/notes.txt': strToU8('nope'),
    '.DS_Store': strToU8('mac'),
    '__MACOSX/._GF GA Rev A.pdf': strToU8('meta'),
  });
  const extracted = extractDrawingZip(packed);
  assert.equal(extracted.files.length, 1);
  assert.equal(extracted.files[0]?.path, 'Ceilings/GF GA Rev A.pdf');
  assert.ok(extracted.skipped.length >= 2);
  const queued = collectDrawingQueue([{ path: 'pack.zip', bytes: packed }]);
  assert.equal(queued.files.length, 1);
  assert.equal(queued.files[0]?.title, 'GF GA');
  assert.equal(queued.files[0]?.revision, 'A');
});

function patchUncompressedSizes(archive: Uint8Array, size: number): Uint8Array {
  const bytes = archive.slice();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < bytes.byteLength - 30; i += 1) {
    const sig = view.getUint32(i, true);
    if (sig === 0x04034b50) view.setUint32(i + 22, size, true);
    if (sig === 0x02014b50) view.setUint32(i + 24, size, true);
  }
  return bytes;
}

test('a PDF over 50 MB is refused from a ZIP before it is uploaded', () => {
  const packed = zipSync({ 'big.pdf': PDF }, { level: 0 });
  const fat = patchUncompressedSizes(packed, 52_428_801);
  assert.throws(() => extractDrawingZip(fat), /50 MB/);
});

test('ZIP uncompressed total over 200 MB is rejected', () => {
  const packed = zipSync(
    { 'a.pdf': PDF, 'b.pdf': PDF, 'c.pdf': PDF, 'd.pdf': PDF, 'e.pdf': PDF },
    { level: 0 }
  );
  const bomb = patchUncompressedSizes(packed, 52_428_800);
  assert.throws(() => extractDrawingZip(bomb), /200 MB/);
});

test('an under-declared stored ZIP entry is capped on actual extracted bytes', () => {
  const oversized = new Uint8Array(52_428_801);
  oversized.set(PDF);
  const packed = zipSync({ 'lie.pdf': oversized }, { level: 0 });
  const lying = patchUncompressedSizes(packed, 120);
  assert.throws(() => extractDrawingZip(lying), /50 MB/);
});
