import { usableLocalStorage } from '../lib/hostStorage.ts';

export const LATEST_DRAWINGS_OPEN_KEY = 'sitepack.jobHome.latestOpen';

/** Default is closed. A missing or unreadable value stays closed. */
export function readLatestDrawingsOpen(): boolean {
  try {
    return usableLocalStorage()?.getItem(LATEST_DRAWINGS_OPEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeLatestDrawingsOpen(open: boolean): void {
  try {
    usableLocalStorage()?.setItem(LATEST_DRAWINGS_OPEN_KEY, open ? '1' : '0');
  } catch {
    // A blocked store leaves the bar closed on the next visit.
  }
}
