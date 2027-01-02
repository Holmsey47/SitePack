import { File } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { removeShareCacheFile, shareCacheFile } from '@/lib/shareCacheFiles';
import { shareDrawing } from '@/lib/shareDrawing';

function copyBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

function pdfName(filename: string): string {
  const safe = filename.replace(/[^\w.\- ]+/g, '').trim() || 'sheet.pdf';
  return safe.toLowerCase().endsWith('.pdf') ? safe : `${safe}.pdf`;
}

function isLocalSheet(uri: string): boolean {
  return (
    uri.startsWith('file:') ||
    uri.startsWith('content:') ||
    uri.startsWith('https://sitepack.cache/') ||
    !uri.includes('://')
  );
}

async function cachedBytes(uri: string): Promise<Uint8Array> {
  const cache = await caches.open('sitepack-drawings');
  const hit = (await cache.match(uri)) ?? (await cache.match(new Request(uri)));
  if (!hit) throw new Error('Could not save the sheet.');
  return new Uint8Array(await hit.arrayBuffer());
}

/** Saves the sheet. Opening the sheet does not call this. */
export async function saveSheet(uri: string, filename: string): Promise<void> {
  const name = pdfName(filename);
  if (Platform.OS === 'web') {
    let href = uri;
    let revoke = '';
    if (uri.startsWith('https://sitepack.cache/')) {
      revoke = URL.createObjectURL(new Blob([copyBytes(await cachedBytes(uri))], { type: 'application/pdf' }));
      href = revoke;
    }
    const anchor = document.createElement('a');
    anchor.href = href;
    anchor.download = name;
    anchor.click();
    if (revoke) URL.revokeObjectURL(revoke);
    return;
  }
  let local = uri;
  if (uri.startsWith('http')) {
    const downloaded = await File.downloadFileAsync(uri, shareCacheFile(name), { idempotent: true });
    local = downloaded.uri;
  }
  try {
    await Sharing.shareAsync(local, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
  } finally {
    if (uri.startsWith('http')) removeShareCacheFile(name);
  }
}

/** Share or save the open drawing. Offline uses the cached bytes or the local file. */
export async function shareOpenDrawing(
  uri: string,
  drawing: { title: string; sheet_number?: string | null; revision?: string | null },
): Promise<void> {
  const local = isLocalSheet(uri);
  await shareDrawing({
    platform: Platform.OS === 'web' ? 'web' : 'native',
    localUri: local ? uri : null,
    remoteUri: local ? null : uri,
    title: drawing.title,
    sheetNumber: drawing.sheet_number,
    revision: drawing.revision,
    readCachedBytes: uri.startsWith('https://sitepack.cache/') ? cachedBytes : undefined,
    downloadNative: async (url, filename) => {
      const downloaded = await File.downloadFileAsync(url, shareCacheFile(filename), { idempotent: true });
      return downloaded.uri;
    },
    shareNative: async (fileUri) => {
      await Sharing.shareAsync(fileUri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
    },
    removeNativeTemp: (filename) => removeShareCacheFile(filename),
    canShareFiles: (file) => {
      if (typeof navigator === 'undefined' || typeof navigator.canShare !== 'function') return false;
      const probe = new globalThis.File([new Uint8Array([37, 80, 68, 70])], file.name, { type: file.type });
      return navigator.canShare({ files: [probe] });
    },
    shareWeb: async (file) => {
      const shared = new globalThis.File([copyBytes(file.bytes)], file.name, { type: file.type });
      await navigator.share({ files: [shared], title: file.name });
    },
    downloadWeb: async (bytes, href, filename) => {
      let link = href;
      let revoke = '';
      if (bytes) {
        revoke = URL.createObjectURL(new Blob([copyBytes(bytes)], { type: 'application/pdf' }));
        link = revoke;
      } else if (href.startsWith('https://sitepack.cache/')) {
        revoke = URL.createObjectURL(new Blob([copyBytes(await cachedBytes(href))], { type: 'application/pdf' }));
        link = revoke;
      }
      const anchor = document.createElement('a');
      anchor.href = link;
      anchor.download = filename;
      anchor.click();
      if (revoke) URL.revokeObjectURL(revoke);
    },
  });
}
