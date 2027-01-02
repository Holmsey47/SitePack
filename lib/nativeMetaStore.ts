import { nativeMetaFileName } from './nativePackPath.ts';

export type NativeDisk = {
  read(name: string): string | null;
  write(name: string, value: string): void;
  remove(name: string): void;
  list(): string[];
  clear(): void;
  drawingExists(siteId: string, drawingId: string): boolean;
  drawingUri(siteId: string, drawingId: string): string;
};

export type MetaEnvelope<T> = {
  userId: string;
  companyId: string;
  value: T;
};

export type NativeOwner = {
  userId: string;
  companyId: string;
};

const OWNER_FILE = 'owner.json';

export function createMemoryDisk(seed?: {
  files?: Record<string, string>;
  drawings?: Record<string, string>;
}): NativeDisk & { files: Map<string, string>; drawings: Map<string, string> } {
  const files = new Map(Object.entries(seed?.files ?? {}));
  const drawings = new Map(Object.entries(seed?.drawings ?? {}));
  return {
    files,
    drawings,
    read(name) {
      return files.get(name) ?? null;
    },
    write(name, value) {
      files.set(name, value);
    },
    remove(name) {
      files.delete(name);
    },
    list() {
      return [...files.keys()];
    },
    clear() {
      files.clear();
      drawings.clear();
    },
    drawingExists(siteId, drawingId) {
      return drawings.has(`${siteId}/${drawingId}`);
    },
    drawingUri(siteId, drawingId) {
      return `file:///documents/sitepack/${siteId}/${drawingId}.pdf`;
    },
  };
}

export function writeNativeOwner(disk: NativeDisk, owner: NativeOwner) {
  disk.write(OWNER_FILE, JSON.stringify(owner));
}

export function readNativeOwner(disk: NativeDisk): NativeOwner | null {
  try {
    const raw = disk.read(OWNER_FILE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { userId?: unknown; companyId?: unknown };
    if (typeof parsed.userId !== 'string' || !parsed.userId) return null;
    return {
      userId: parsed.userId,
      companyId: typeof parsed.companyId === 'string' ? parsed.companyId : '',
    };
  } catch {
    return null;
  }
}

export function writeNativeMeta<T>(disk: NativeDisk, key: string, owner: NativeOwner, value: T) {
  const envelope: MetaEnvelope<T> = { userId: owner.userId, companyId: owner.companyId, value };
  disk.write(nativeMetaFileName(key), JSON.stringify(envelope));
}

export function readNativeMeta<T>(disk: NativeDisk, key: string, owner: NativeOwner | null): T | null {
  if (!owner?.userId) return null;
  try {
    const raw = disk.read(nativeMetaFileName(key));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MetaEnvelope<T>;
    if (parsed?.userId !== owner.userId) return null;
    if (owner.companyId && parsed.companyId && parsed.companyId !== owner.companyId) return null;
    return parsed.value ?? null;
  } catch {
    return null;
  }
}

export function nativeMetaKeys(disk: NativeDisk): string[] {
  return disk
    .list()
    .filter((name) => name.endsWith('.json') && name !== OWNER_FILE)
    .map((name) => name.slice(0, -'.json'.length));
}

/** Keep only sheets whose canonical file is still on disk. */
export function verifiedPackItems<T extends { drawingId: string }>(
  disk: NativeDisk,
  siteId: string,
  items: readonly T[],
): T[] {
  return items.filter((item) => disk.drawingExists(siteId, item.drawingId));
}
