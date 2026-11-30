// "Open Crew when I sign in" (direct-download builds).

import { isStoreEdition } from './storeFlavor';

// The argument the login item starts Crew with (Windows and Linux; on a Mac the system says so
// itself)
export const LOGIN_ARG = '--crew-login';

/** The slice of Electron's `app` this needs, so a test can pass a fake */
export interface LoginItemApp {
  setLoginItemSettings(settings: { openAtLogin: boolean; args?: string[] }): void;
  getLoginItemSettings(): { wasOpenedAtLogin?: boolean };
}

/** turns the login item on or off */
export function applyLoginItem(
  app: LoginItemApp,
  on: boolean,
  options: { store?: boolean } = {},
): boolean {
  if (options.store ?? isStoreEdition()) return false;
  try {
    app.setLoginItemSettings({ openAtLogin: on, args: [LOGIN_ARG] });
    return true;
  } catch {
    return false;
  }
}

export function wasOpenedAtLogin(
  app: LoginItemApp,
  argv: readonly string[] = process.argv,
): boolean {
  if (argv.includes(LOGIN_ARG)) return true;
  try {
    return app.getLoginItemSettings().wasOpenedAtLogin === true;
  } catch {
    return false;
  }
}
