export const SHARE_CACHE_DIR = 'sitepack-share';

export type ShareCacheDisk = {
  write(name: string, bytes: string): void;
  remove(name: string): void;
  clear(): void;
  list(): string[];
};

export function createMemoryShareCache(): ShareCacheDisk & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return {
    files,
    write(name, bytes) {
      files.set(name, bytes);
    },
    remove(name) {
      files.delete(name);
    },
    clear() {
      files.clear();
    },
    list() {
      return [...files.keys()];
    },
  };
}

/** Download into the share folder, share it, then delete that temp file. */
export async function shareDownloadedFile(input: {
  filename: string;
  download: (filename: string) => Promise<string>;
  share: (uri: string) => Promise<void>;
  remove: (filename: string) => void;
}): Promise<void> {
  const uri = await input.download(input.filename);
  try {
    await input.share(uri);
  } finally {
    input.remove(input.filename);
  }
}
