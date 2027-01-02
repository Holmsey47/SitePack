import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { SHARE_CACHE_DIR } from '@/lib/shareCache';

function shareDirectory(): Directory {
  const dir = new Directory(Paths.cache, SHARE_CACHE_DIR);
  dir.create({ intermediates: true, idempotent: true });
  return dir;
}

export function shareCacheFile(filename: string): File {
  return new File(shareDirectory(), filename);
}

export function removeShareCacheFile(filename: string) {
  if (Platform.OS === 'web') return;
  try {
    const file = new File(new Directory(Paths.cache, SHARE_CACHE_DIR), filename);
    if (file.exists) file.delete();
  } catch {
    // The share sheet already closed. A leftover file is cleared on sign-out.
  }
}

/** Sign-out removes every share temp file. */
export async function clearShareCache(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const dir = new Directory(Paths.cache, SHARE_CACHE_DIR);
    if (dir.exists) dir.delete();
  } catch {
    // A failed wipe must not block sign-out.
  }
}
