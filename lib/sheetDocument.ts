import { bytesToBase64 } from '@/data/base64';
import { File } from 'expo-file-system';
import { loadPdfjsSource } from './pdfjsCache';
import { sheetViewHtml } from './sheetHtml';

export const SHEET_OPEN_ERROR = 'Could not open the sheet.';

function isDeviceFile(uri: string): boolean {
  return uri.startsWith('file:') || uri.startsWith('content:');
}

async function cachedDrawingBytes(uri: string): Promise<Uint8Array> {
  const cache = await caches.open('sitepack-drawings');
  const hit = (await cache.match(uri)) ?? (await cache.match(new Request(uri)));
  if (!hit) throw new Error(SHEET_OPEN_ERROR);
  return new Uint8Array(await hit.arrayBuffer());
}

async function pdfBase64(uri: string): Promise<string> {
  if (isDeviceFile(uri)) return new File(uri).base64();
  if (uri.startsWith('blob:')) throw new Error(SHEET_OPEN_ERROR);
  if (uri.startsWith('https://sitepack.cache/') || !uri.includes('://')) return bytesToBase64(await cachedDrawingBytes(uri));
  const response = await fetch(uri);
  if (!response.ok) throw new Error(SHEET_OPEN_ERROR);
  return bytesToBase64(new Uint8Array(await response.arrayBuffer()));
}

/** Library and worker ship in the app. Offline reads use the saved copy. */
export async function loadSheetHtml(uri: string): Promise<string> {
  const [pdf, library, worker] = await Promise.all([
    pdfBase64(uri),
    loadPdfjsSource('library'),
    loadPdfjsSource('worker'),
  ]);
  return sheetViewHtml(pdf, library, worker);
}
