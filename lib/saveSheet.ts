import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

function pdfName(filename: string): string {
  const safe = filename.replace(/[^\w.\- ]+/g, '').trim() || 'sheet.pdf';
  return safe.toLowerCase().endsWith('.pdf') ? safe : `${safe}.pdf`;
}

/** Saves the sheet. Opening the sheet does not call this. */
export async function saveSheet(uri: string, filename: string): Promise<void> {
  const name = pdfName(filename);
  if (Platform.OS === 'web') {
    let href = uri;
    let revoke = '';
    if (uri.startsWith('https://sitepack.cache/')) {
      const cache = await caches.open('sitepack-drawings');
      const hit = (await cache.match(uri)) ?? (await cache.match(new Request(uri)));
      if (!hit) throw new Error('Could not save the sheet.');
      revoke = URL.createObjectURL(new Blob([await hit.arrayBuffer()], { type: 'application/pdf' }));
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
    const downloaded = await File.downloadFileAsync(uri, new File(Paths.cache, name), { idempotent: true });
    local = downloaded.uri;
  }
  await Sharing.shareAsync(local, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
}
