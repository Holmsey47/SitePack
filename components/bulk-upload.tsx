import { BulkDropzone } from '@/components/bulk-dropzone';
import { Button, ChoiceChip, ErrorText, Field, Muted } from '@/components/ui';
import {
  FOLDER_PRESETS,
  LABEL_LIMIT,
  LEVEL_PRESETS,
  OTHER_FOLDER,
  limitLabel,
} from '@/data/folders';
import { repo } from '@/data/index';
import { newId } from '@/data/newId';
import type { Drawing } from '@/data/types';
import { collectDrawingQueue, ZipDrawingError, type IncomingDrawingFile } from '@/lib/bulkDrawingCollect';
import { skippedFilesNote, type QueuedDrawingFile } from '@/lib/bulkDrawingParser';
import {
  batchHasBlockingIssues,
  crossFolderPrompt,
  matchQueuedDrawings,
  replaceIdForUpload,
  showCrossFolderPrompt,
  type MatchedDrawingRow,
} from '@/lib/bulkDrawingMatch';
import { commitDrawingFile } from '@/lib/drawingUpload';
import { pickWebFolder, pickWebPdfsOrZip } from '@/lib/webPickers';
import { readPickedBytes } from '@/lib/uploadBytes';
import { hit, space, textStyle, theme } from '@/lib/theme';
import { Text } from '@/src/theme/text';
import * as DocumentPicker from 'expo-document-picker';
import { useEffect, useMemo, useState } from 'react';
import { Platform, View } from 'react-native';

type RowStatus = 'ready' | 'uploading' | 'uploaded' | 'replaced' | 'failed';

type ReviewRow = MatchedDrawingRow & {
  status: RowStatus;
  statusLine: string;
};

const CONCURRENCY = 2;

function statusFor(row: MatchedDrawingRow, status: RowStatus, reason?: string): string {
  if (status === 'uploaded') return 'Uploaded';
  if (status === 'replaced') return `Replaced Rev ${row.replacesRevision ?? row.crossFolder?.revision ?? ''}`.trim();
  if (status === 'failed') return `Failed: ${reason || 'Upload failed'}`;
  if (status === 'uploading') return 'Uploading…';
  if (row.duplicateInBatch) return 'Same title as another file in this batch';
  if (row.replacesRevision) return `Replaces Rev ${row.replacesRevision}`;
  if (row.crossFolderConfirmed && row.crossFolder) return `Replaces Rev ${row.crossFolder.revision}`;
  return 'Ready';
}

async function pickNativePdfs(): Promise<IncomingDrawingFile[]> {
  const result = await DocumentPicker.getDocumentAsync({
    type: 'application/pdf',
    copyToCacheDirectory: true,
    multiple: true,
  });
  if (result.canceled) return [];
  const files: IncomingDrawingFile[] = [];
  for (const asset of result.assets) {
    files.push({ path: asset.name, bytes: await readPickedBytes(asset, Platform.OS) });
  }
  return files;
}

async function pickNativeZip(): Promise<IncomingDrawingFile[]> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/zip', 'application/x-zip-compressed', 'application/octet-stream'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets[0]) return [];
  const asset = result.assets[0];
  if (!asset.name.toLowerCase().endsWith('.zip')) {
    throw new Error('Choose a .zip file.');
  }
  return [{ path: asset.name, bytes: await readPickedBytes(asset, Platform.OS) }];
}

export function BulkUploadPanel({
  siteId,
  companyId,
  onBusy,
  onDone,
}: {
  siteId: string;
  companyId: string;
  onBusy: (busy: boolean) => void;
  onDone: (summary: string) => void;
}) {
  const [folderName, setFolderName] = useState('');
  const [levelName, setLevelName] = useState('');
  const [folderNote, setFolderNote] = useState('');
  const [levelNote, setLevelNote] = useState('');
  const [dated, setDated] = useState(new Date().toISOString().slice(0, 10));
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [confirmed, setConfirmed] = useState<Record<string, string>>({});
  const [skippedCount, setSkippedCount] = useState(0);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState('');
  const [uploading, setUploading] = useState(false);
  const [currentDrawings, setCurrentDrawings] = useState<Drawing[]>([]);

  const blocking = useMemo(() => (rows.length === 0 ? null : batchHasBlockingIssues(rows)), [rows]);
  const failed = rows.filter((row) => row.status === 'failed');
  const finished = rows.length > 0 && rows.every((row) => row.status === 'uploaded' || row.status === 'replaced' || row.status === 'failed');

  function rematch(
    next: QueuedDrawingFile[],
    drawings = currentDrawings,
    nextConfirmed = confirmed,
    folder = folderName,
    level = levelName
  ): ReviewRow[] {
    return matchQueuedDrawings(next, drawings, { folder, level }, nextConfirmed).map((row) => ({
      ...row,
      status: 'ready' as const,
      statusLine: statusFor(row, 'ready'),
    }));
  }

  useEffect(() => {
    setRows((current) => (current.length === 0 ? current : rematch(current)));
    // Folder and level choose the supersede scope for the whole batch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folderName, levelName]);

  async function ingest(incoming: IncomingDrawingFile[]) {
    setError('');
    try {
      const drawings = await repo.listDrawings(siteId);
      setCurrentDrawings(drawings);
      const collected = collectDrawingQueue(incoming);
      setSkippedCount(collected.skipped.length);
      setConfirmed({});
      setRows(rematch(collected.files, drawings, {}));
      if (collected.files.length === 0) setError('No PDFs found in that selection.');
    } catch (err) {
      const message =
        err instanceof ZipDrawingError || err instanceof Error ? err.message : 'Could not read those files.';
      setError(message);
    }
  }

  function updateRow(id: string, patch: Partial<Pick<ReviewRow, 'title' | 'sheetNumber' | 'revision'>>) {
    setRows((current) => {
      const next = current.map((row) => (row.id === id ? { ...row, ...patch } : row));
      return rematch(next, currentDrawings);
    });
  }

  function confirmCrossFolder(id: string, value: boolean) {
    setConfirmed((current) => {
      const next = { ...current };
      const targetId = rows.find((row) => row.id === id)?.crossFolder?.id;
      if (value && targetId) next[id] = targetId;
      else delete next[id];
      setRows((rowsNow) => rematch(rowsNow, currentDrawings, next));
      return next;
    });
  }

  async function uploadRows(targets: ReviewRow[]) {
    if (Array.from(folderName).length > LABEL_LIMIT || Array.from(levelName).length > LABEL_LIMIT) {
      setError('Folder name and level can be at most 40 characters.');
      return;
    }
    const issue = batchHasBlockingIssues(targets);
    if (issue) {
      setError(issue);
      return;
    }
    setUploading(true);
    onBusy(true);
    setError('');
    let done = 0;
    const total = targets.length;
    const queue = [...targets];

    async function worker() {
      for (;;) {
        const row = queue.shift();
        if (!row) return;
        setRows((current) =>
          current.map((item) =>
            item.id === row.id ? { ...item, status: 'uploading', statusLine: statusFor(item, 'uploading') } : item
          )
        );
        setProgress(`Uploading ${Math.min(done + 1, total)} of ${total}… ${row.fileName}`);
        const drawingId = newId();
        const replaceDrawingId = replaceIdForUpload(row);
        try {
          await commitDrawingFile({
            upload: () =>
              repo.uploadDrawingFile({
                companyId,
                siteId,
                drawingId,
                bytes: row.bytes,
                contentType: 'application/pdf',
                fileName: row.fileName,
              }),
            insert: (uploaded) =>
              repo.replaceDrawing({
                id: drawingId,
                siteId,
                title: row.title.trim(),
                sheetNumber: row.sheetNumber.trim() || null,
                revision: row.revision.trim(),
                dated: dated || null,
                storagePath: uploaded.storagePath,
                fileSizeBytes: uploaded.fileSizeBytes,
                contentType: 'application/pdf',
                replaceDrawingId,
                folder: folderName,
                level: levelName,
              }),
            remove: (storagePath) => repo.removeUncommittedDrawing(storagePath),
          });
          const status: RowStatus = replaceDrawingId ? 'replaced' : 'uploaded';
          setRows((current) =>
            current.map((item) =>
              item.id === row.id ? { ...item, status, statusLine: statusFor(item, status) } : item
            )
          );
        } catch (err) {
          const reason = err instanceof Error ? err.message : 'Upload failed';
          setRows((current) =>
            current.map((item) =>
              item.id === row.id ? { ...item, status: 'failed', statusLine: statusFor(item, 'failed', reason) } : item
            )
          );
        } finally {
          done += 1;
          setProgress(`Uploading ${done} of ${total}…`);
        }
      }
    }

    try {
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, targets.length) }, () => worker()));
      setProgress('');
    } finally {
      setUploading(false);
      onBusy(false);
    }
  }

  const readyCount = rows.filter((row) => row.status === 'ready' || row.status === 'failed').length;

  return (
    <View style={{ gap: space.md, width: '100%', maxWidth: 720, alignSelf: 'center' }}>
      <Text style={textStyle.title}>Bulk upload</Text>
      <Muted>Drop a folder, PDFs, or a ZIP. Titles come from the file names. One folder and level apply to the batch.</Muted>
      <Text style={{ color: theme.text, fontWeight: '800' }}>Folder</Text>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {FOLDER_PRESETS.map((preset) => {
          const selected = folderName.trim() === preset || (preset === OTHER_FOLDER && folderName.trim() === '');
          return (
            <ChoiceChip
              key={preset}
              label={preset}
              selected={selected}
              onPress={() => {
                setFolderName(preset);
                setFolderNote('');
              }}
            />
          );
        })}
      </View>
      <Field
        label="Folder name"
        value={folderName}
        onChangeText={(value) => {
          setFolderName(limitLabel(value));
          setFolderNote(Array.from(value).length > LABEL_LIMIT ? 'Folder name can be at most 40 characters.' : '');
        }}
        autoCapitalize="words"
        placeholder="Or type a name. Blank is Other."
        maxLength={LABEL_LIMIT}
      />
      <Text style={{ color: folderNote ? theme.danger : theme.text, fontWeight: '700' }}>
        {folderNote || '40 characters at most.'}
      </Text>
      <Text style={{ color: theme.text, fontWeight: '800' }}>Level</Text>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {LEVEL_PRESETS.map((preset) => (
          <ChoiceChip
            key={preset}
            label={preset}
            selected={levelName.trim() === preset}
            onPress={() => {
              setLevelName(preset);
              setLevelNote('');
            }}
          />
        ))}
      </View>
      <Field
        label="Level name"
        value={levelName}
        onChangeText={(value) => {
          setLevelName(limitLabel(value));
          setLevelNote(Array.from(value).length > LABEL_LIMIT ? 'Level can be at most 40 characters.' : '');
        }}
        autoCapitalize="words"
        placeholder="Optional. Blank is fine."
        maxLength={LABEL_LIMIT}
      />
      <Text style={{ color: levelNote ? theme.danger : theme.text, fontWeight: '700' }}>
        {levelNote || '40 characters at most. Blank is fine.'}
      </Text>
      <Field label="Dated" value={dated} onChangeText={setDated} placeholder="YYYY-MM-DD" />

      <BulkDropzone disabled={uploading} onFiles={(files) => void ingest(files)}>
        <Muted>Drop a folder of drawings here, or choose files.</Muted>
        {Platform.OS === 'web' ? (
          <Button
            label="Choose folder"
            variant="secondary"
            minHeight={hit.secondary}
            disabled={uploading}
            onPress={() => {
              void pickWebFolder()
                .then((files) => ingest(files))
                .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Could not read that folder.'));
            }}
          />
        ) : null}
        <Button
          label="Choose PDFs or ZIP"
          variant="secondary"
          minHeight={hit.secondary}
          disabled={uploading}
          onPress={() => {
            const pick =
              Platform.OS === 'web'
                ? pickWebPdfsOrZip()
                : pickNativePdfs();
            void pick
              .then((files) => ingest(files))
              .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Could not read those files.'));
          }}
        />
        {Platform.OS !== 'web' ? (
          <Button
            label="Choose ZIP"
            variant="secondary"
            minHeight={hit.secondary}
            disabled={uploading}
            onPress={() => {
              void pickNativeZip()
                .then((files) => ingest(files))
                .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Could not read that ZIP.'));
            }}
          />
        ) : null}
      </BulkDropzone>

      {rows.length > 0 || skippedCount > 0 ? <Muted>{skippedFilesNote(rows.length, skippedCount)}</Muted> : null}
      {progress ? (
        <View
          accessibilityRole="progressbar"
          style={{
            minHeight: hit.min,
            borderRadius: 12,
            backgroundColor: theme.surface,
            borderWidth: 1,
            borderColor: theme.line,
            padding: space.md,
            justifyContent: 'center',
          }}>
          <Text style={textStyle.bodyStrong}>{progress}</Text>
        </View>
      ) : null}

      {rows.map((row) => (
        <View
          key={row.id}
          style={{
            gap: space.sm,
            padding: space.md,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: row.duplicateInBatch || row.status === 'failed' || row.needsRevision ? theme.danger : theme.line,
            backgroundColor: theme.surface,
          }}>
          <Muted>{row.fileName}</Muted>
          <Field label="Title" value={row.title} onChangeText={(value) => updateRow(row.id, { title: value })} autoCapitalize="words" />
          <Field label="Sheet number" value={row.sheetNumber} onChangeText={(value) => updateRow(row.id, { sheetNumber: value })} />
          <Field label="Revision" value={row.revision} onChangeText={(value) => updateRow(row.id, { revision: value })} placeholder="Required" />
          {row.needsRevision && (row.status === 'ready' || row.status === 'failed') ? (
            <Text style={[textStyle.bodyStrong, { color: theme.danger }]}>Needs a revision</Text>
          ) : row.replacesRevision && (row.status === 'ready' || row.status === 'failed') ? (
            <Text style={[textStyle.bodyStrong, { color: theme.current }]}>Replaces Rev {row.replacesRevision}</Text>
          ) : (
            <Text
              style={[
                textStyle.bodyStrong,
                { color: row.status === 'failed' || row.duplicateInBatch ? theme.danger : theme.current },
              ]}>
              {row.statusLine}
            </Text>
          )}
          {showCrossFolderPrompt(row) && row.crossFolder ? (
            <View style={{ gap: space.sm }}>
              <Text style={textStyle.bodyStrong}>{crossFolderPrompt(row.crossFolder)}</Text>
              <Button
                label={row.crossFolderConfirmed ? 'Will replace that sheet' : 'Replace that sheet'}
                variant={row.crossFolderConfirmed ? 'primary' : 'secondary'}
                minHeight={48}
                disabled={uploading}
                onPress={() => confirmCrossFolder(row.id, !row.crossFolderConfirmed)}
              />
            </View>
          ) : null}
          {row.status === 'ready' || row.status === 'failed' ? (
            <Button
              label="Remove"
              variant="ghost"
              minHeight={48}
              disabled={uploading}
              onPress={() => setRows((current) => rematch(current.filter((item) => item.id !== row.id)))}
            />
          ) : null}
        </View>
      ))}

      <ErrorText>{error || blocking || ''}</ErrorText>
      {rows.length > 0 && !finished ? (
        <Button
          label={`Upload ${rows.length} drawing${rows.length === 1 ? '' : 's'}`}
          onPress={() => void uploadRows(rows.filter((row) => row.status === 'ready'))}
          loading={uploading}
          disabled={Boolean(blocking) || uploading || rows.length === 0}
        />
      ) : null}
      {failed.length > 0 && !uploading ? (
        <Button
          label="Retry failed"
          onPress={() => void uploadRows(failed)}
          disabled={uploading}
        />
      ) : null}
      {finished ? (
        <Button
          label="Back to pack"
          onPress={() => {
            const uploaded = rows.filter((row) => row.status === 'uploaded' || row.status === 'replaced').length;
            onDone(`${uploaded} drawing${uploaded === 1 ? '' : 's'} uploaded.`);
          }}
        />
      ) : null}
      {readyCount > 0 && finished ? (
        <Muted>Failed files stay listed so you can retry them.</Muted>
      ) : null}
    </View>
  );
}
