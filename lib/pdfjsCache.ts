import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';

/** Fixed keys. The hashed export URL changes every build; the bytes do not need that name. */
export const PDFJS_CACHE = 'sitepack-pdfjs';
export const PDFJS_LIBRARY_URL = 'https://sitepack.cache/offline/pdfjs/pdf.min.pdfjs';
export const PDFJS_WORKER_URL = 'https://sitepack.cache/offline/pdfjs/pdf.worker.min.pdfjs';

const LIBRARY = require('../assets/pdfjs/pdf.min.pdfjs');
const WORKER = require('../assets/pdfjs/pdf.worker.min.pdfjs');

function cacheUrl(kind: 'library' | 'worker'): string {
  return kind === 'library' ? PDFJS_LIBRARY_URL : PDFJS_WORKER_URL;
}

export async function readCachedPdfjs(kind: 'library' | 'worker'): Promise<string | null> {
  if (Platform.OS !== 'web' || typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(PDFJS_CACHE);
    const hit = (await cache.match(cacheUrl(kind))) ?? (await cache.match(new Request(cacheUrl(kind))));
    if (!hit) return null;
    return hit.text();
  } catch {
    return null;
  }
}

async function writeCachedPdfjs(kind: 'library' | 'worker', source: string): Promise<void> {
  if (Platform.OS !== 'web' || typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(PDFJS_CACHE);
    await cache.put(cacheUrl(kind), new Response(source, { headers: { 'Content-Type': 'text/plain' } }));
  } catch {
    // A full cache still leaves the network copy usable while online.
  }
}

async function fetchBundled(moduleId: number): Promise<string> {
  const asset = Asset.fromModule(moduleId);
  await asset.downloadAsync();
  const uri = asset.localUri ?? asset.uri;
  if (!uri) throw new Error('Could not open the sheet.');
  // Android release builds hand back a file or content URI. fetch cannot read those.
  if (uri.startsWith('file:') || uri.startsWith('content:')) return new File(uri).text();
  const response = await fetch(uri);
  if (!response.ok) throw new Error('Could not open the sheet.');
  return response.text();
}

/** Store pdf.js and its worker so a later offline open does not fetch them. */
export async function cachePdfjsAssets(): Promise<void> {
  if (Platform.OS !== 'web') return;
  const [library, worker] = await Promise.all([fetchBundled(LIBRARY), fetchBundled(WORKER)]);
  await writeCachedPdfjs('library', library);
  await writeCachedPdfjs('worker', worker);
}

/** Cache first. A network read fills the cache for the next offline open. */
export async function loadPdfjsSource(kind: 'library' | 'worker'): Promise<string> {
  const cached = await readCachedPdfjs(kind);
  if (cached) return cached;
  const source = await fetchBundled(kind === 'library' ? LIBRARY : WORKER);
  await writeCachedPdfjs(kind, source);
  return source;
}
