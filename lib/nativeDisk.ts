import { PACK_DIRECTORY_CREATE } from '@/data/walk';
import { Directory, File, Paths } from 'expo-file-system';
import { nativeDrawingFileName, nativeMetaFileName } from '@/lib/nativePackPath';
import type { NativeDisk } from '@/lib/nativeMetaStore';

function root(): Directory {
  const folder = new Directory(Paths.document, 'sitepack');
  folder.create(PACK_DIRECTORY_CREATE);
  return folder;
}

const PERSON_FILE = 'sitepack-person.json';

export function readNativePersonFile(): string | null {
  try {
    const file = new File(Paths.document, PERSON_FILE);
    if (!file.exists) return null;
    return file.textSync();
  } catch {
    return null;
  }
}

export function writeNativePersonFile(value: string | null) {
  const file = new File(Paths.document, PERSON_FILE);
  if (value == null) {
    if (file.exists) file.delete();
    return;
  }
  if (!file.exists) file.create();
  file.write(value);
}

/** Document-directory JSON and PDFs. Survives app kill. Not the cache directory. */
export function documentNativeDisk(): NativeDisk {
  return {
    read(name) {
      try {
        const file = new File(root(), name);
        if (!file.exists) return null;
        return file.textSync();
      } catch {
        return null;
      }
    },
    write(name, value) {
      const file = new File(root(), name);
      if (!file.exists) file.create();
      file.write(value);
    },
    remove(name) {
      try {
        const file = new File(root(), name);
        if (file.exists) file.delete();
      } catch {
        // Already gone.
      }
    },
    list() {
      try {
        return root()
          .list()
          .filter((entry) => !(entry instanceof Directory))
          .map((entry) => decodeURIComponent(entry.uri.split('/').pop() ?? ''));
      } catch {
        return [];
      }
    },
    clear() {
      try {
        const folder = new Directory(Paths.document, 'sitepack');
        if (folder.exists) folder.delete();
      } catch {
        // Already gone.
      }
    },
    drawingExists(siteId, drawingId) {
      try {
        const file = new File(new Directory(Paths.document, 'sitepack', siteId), nativeDrawingFileName(drawingId));
        return file.exists;
      } catch {
        return false;
      }
    },
    drawingUri(siteId, drawingId) {
      return new File(new Directory(Paths.document, 'sitepack', siteId), nativeDrawingFileName(drawingId)).uri;
    },
  };
}

export function nativeMetaName(key: string): string {
  return nativeMetaFileName(key);
}
