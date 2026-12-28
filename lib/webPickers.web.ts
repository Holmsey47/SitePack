import { filesFromList } from '@/components/bulk-dropzone.web';
import type { IncomingDrawingFile } from './bulkDrawingCollect.ts';

function openPicker(options: { accept?: string; multiple?: boolean; directory?: boolean }): Promise<FileList | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = options.multiple !== false;
    if (options.accept) input.accept = options.accept;
    if (options.directory) {
      input.setAttribute('webkitdirectory', '');
      input.setAttribute('directory', '');
    }
    input.style.display = 'none';
    const finish = (files: FileList | null) => {
      input.remove();
      resolve(files);
    };
    input.addEventListener('change', () => finish(input.files));
    input.addEventListener('cancel', () => finish(null));
    document.body.appendChild(input);
    input.click();
  });
}

export async function pickWebFolder(): Promise<IncomingDrawingFile[]> {
  return filesFromList(await openPicker({ directory: true, multiple: true }), true);
}

export async function pickWebPdfsOrZip(): Promise<IncomingDrawingFile[]> {
  return filesFromList(
    await openPicker({
      accept: '.pdf,.zip,application/pdf,application/zip,application/x-zip-compressed',
      multiple: true,
    }),
    false
  );
}
