/** iPhone Safari Add to Home Screen. Never shown inside the installed PWA. */

export const ADD_HOME_HINT_KEY = 'sitepack.addHomeHint.dismissed';
export const ADD_HOME_HINT = 'Tap Share → Add to Home Screen';

export function isIosSafari(userAgent: string, standalone: boolean): boolean {
  if (standalone) return false;
  const ua = userAgent || '';
  const iOS = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && ua.includes('Mobile'));
  const webkit = /WebKit/.test(ua);
  const notOther = !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return iOS && webkit && notOther;
}

export function isStandaloneDisplay(input: {
  standalone?: boolean;
  displayModeStandalone?: boolean;
}): boolean {
  return input.standalone === true || input.displayModeStandalone === true;
}

export function shouldShowAddHomeHint(input: {
  os: string;
  userAgent: string;
  standalone: boolean;
  dismissed: boolean;
}): boolean {
  if (input.os !== 'web') return false;
  if (input.dismissed) return false;
  return isIosSafari(input.userAgent, input.standalone);
}
