import { sharePdfFilename } from './nativePackPath.ts';

export { sharePdfFilename };

export type ShareDrawingInput = {
  platform: 'web' | 'native';
  localUri: string | null;
  remoteUri: string | null;
  title: string;
  sheetNumber?: string | null;
  revision?: string | null;
  readCachedBytes?: (uri: string) => Promise<Uint8Array>;
  downloadNative?: (url: string, filename: string) => Promise<string>;
  shareNative?: (uri: string, filename: string) => Promise<void>;
  removeNativeTemp?: (filename: string) => void;
  canShareFiles?: (file: { name: string; type: string }) => boolean;
  shareWeb?: (file: { name: string; type: string; bytes: Uint8Array }) => Promise<void>;
  downloadWeb?: (bytes: Uint8Array | null, href: string, filename: string) => Promise<void>;
};

/** Share a drawing the viewer can already open. Saved files are shared as-is. */
export async function shareDrawing(input: ShareDrawingInput): Promise<'shared' | 'downloaded'> {
  const filename = sharePdfFilename(input.title, input.sheetNumber, input.revision);
  if (input.platform === 'native') {
    if (!input.shareNative) throw new Error('Could not share the sheet.');
    if (input.localUri) {
      await input.shareNative(input.localUri, filename);
      return 'shared';
    }
    if (!input.remoteUri || !input.downloadNative) throw new Error('Could not share the sheet.');
    const cached = await input.downloadNative(input.remoteUri, filename);
    try {
      await input.shareNative(cached, filename);
    } finally {
      input.removeNativeTemp?.(filename);
    }
    return 'shared';
  }

  const source = input.localUri ?? input.remoteUri;
  if (!source) throw new Error('Could not share the sheet.');
  let bytes: Uint8Array | null = null;
  if (input.localUri && input.readCachedBytes) bytes = await input.readCachedBytes(input.localUri);
  const file = { name: filename, type: 'application/pdf' };
  if (bytes && input.canShareFiles?.(file) && input.shareWeb) {
    await input.shareWeb({ ...file, bytes });
    return 'shared';
  }
  if (!input.downloadWeb) throw new Error('Could not share the sheet.');
  await input.downloadWeb(bytes, source, filename);
  return 'downloaded';
}
