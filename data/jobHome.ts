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

/** The last tile spans the row when it would otherwise sit alone. */
export function jobTileSpansRow(index: number, count: number, columns = 2): boolean {
  if (count <= 0 || columns <= 0) return false;
  return index === count - 1 && count % columns === 1;
}

/** Closed Latest drawings bar, used by the 360×740 fit calculation. */
export const LATEST_BAR_HEIGHT = 54;
export const LATEST_ROW_HEIGHT = 54;
export const JOB_HOME_PHONE_WIDTH = 360;
export const JOB_HOME_PHONE_HEIGHT = 740;
/** Header plus the screen's top padding, measured on the 360×740 web viewport. */
export const JOB_HOME_HEADER_AND_PAD = 80;
export const JOB_HOME_TITLE_LINE = 34;
export const JOB_HOME_SEARCH_HEIGHT = 50;
export const JOB_HOME_GAP = 12;

/** Drawings tile is 122px because it also shows the sheet count. Other tiles stay 120. */
export const JOB_HOME_DRAWINGS_TILE_HEIGHT = 122;

/**
 * Height of Job home with Latest drawings closed.
 * 360×740 budget: header+pad 80, title 34 (68 if two lines), gap 12, search 50,
 * gap 12, closed bar 54, gap 12, then tile rows 122 + 120 + 120 with 12px gaps.
 * One-line title ends at 640. Two-line title ends at 674. Both fit in 740.
 */
export function jobHomeClosedContentHeight(titleLines = 1): number {
  const tiles = JOB_HOME_DRAWINGS_TILE_HEIGHT + JOB_TILE_MIN_HEIGHT * 2 + JOB_HOME_GAP * 2;
  return (
    JOB_HOME_HEADER_AND_PAD +
    JOB_HOME_TITLE_LINE * titleLines +
    JOB_HOME_GAP +
    JOB_HOME_SEARCH_HEIGHT +
    JOB_HOME_GAP +
    LATEST_BAR_HEIGHT +
    JOB_HOME_GAP +
    tiles
  );
}

export function jobHomeClosedFitsPhone(titleLines = 1): boolean {
  return jobHomeClosedContentHeight(titleLines) <= JOB_HOME_PHONE_HEIGHT;
}
