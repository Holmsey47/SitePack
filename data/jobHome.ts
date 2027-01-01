import type { Role } from './types.ts';

export type JobTileCountSource = 'drawings' | 'snags' | 'variations' | 'requests' | 'documents' | null;

export type JobTile = {
  id: string;
  label: string;
  icon: string;
  route: (siteId: string) => string;
  countSource: JobTileCountSource;
  visibleFor: (role: Role | undefined) => boolean;
};

const everyone = () => true;

/** Owner and site manager. Operatives do not see these tiles. */
export function ownerOrManager(role: Role | undefined): boolean {
  return role === 'owner' || role === 'cm';
}

/**
 * Job home tiles, in order. Later work (tick off, materials, completed works)
 * slots in here. Ship only the five tiles below.
 */
export const JOB_HOME_TILES: readonly JobTile[] = [
  {
    id: 'drawings',
    label: 'Drawings',
    icon: 'description',
    route: (siteId) => `/sites/${siteId}/drawings`,
    countSource: 'drawings',
    visibleFor: everyone,
  },
  {
    id: 'snags',
    label: 'Snags',
    icon: 'report',
    route: (siteId) => `/sites/${siteId}/snags`,
    countSource: 'snags',
    visibleFor: everyone,
  },
  {
    id: 'variations',
    label: 'Variations',
    icon: 'compare_arrows',
    route: (siteId) => `/sites/${siteId}/variations`,
    countSource: 'variations',
    visibleFor: everyone,
  },
  {
    id: 'requests',
    label: 'Requests',
    icon: 'assignment',
    route: (siteId) => `/sites/${siteId}/requests`,
    countSource: 'requests',
    visibleFor: everyone,
  },
  {
    id: 'documents',
    label: 'Induction & RAMS',
    icon: 'inventory_2',
    route: (siteId) => `/sites/${siteId}/documents`,
    countSource: 'documents',
    visibleFor: everyone,
  },
];

export function visibleJobTiles(
  role: Role | undefined,
  tiles: readonly JobTile[] = JOB_HOME_TILES,
): JobTile[] {
  return tiles.filter((tile) => tile.visibleFor(role));
}

export const JOB_TILE_MIN_HEIGHT = 120;
export const JOB_HOME_MAX_WIDTH = 960;
export const SIGNED_OUT_MAX_WIDTH = 480;

/** Two tiles on a phone. Up to four on a wide screen. */
export function jobTileColumns(width: number): number {
  if (width >= 900) return 4;
  if (width >= 640) return 3;
  return 2;
}

/** On the phone 2-col grid, an odd tile count leaves the last tile across the full row. */
export function jobTileSpansRow(index: number, count: number, columns = 2): boolean {
  return columns === 2 && count % 2 === 1 && index === count - 1;
}
