// The Microsoft Store edition (an MSIX package) and the one thing it changes at run time

import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

type Env = Readonly<Record<string, string | undefined>>;

// True when running from the Microsoft Store package (or when forced for testing).
export function isStoreEdition(
  proc: { windowsStore?: boolean } = process,
  env: Env = process.env,
): boolean {
  if (env['CREW_STORE_EDITION'] === '1') return true;
  return proc.windowsStore === true;
}

export function crewHomeDir(env: Env = process.env, home: string = homedir()): string {
  const override = env['CREW_HOME']?.trim();
  return override ? override : join(home, '.crew');
}

/** The user-data folder of the Store edition */
export function storeUserDataDir(env: Env = process.env, home: string = homedir()): string {
  return join(crewHomeDir(env, home), 'data');
}

// The slice of Electron's `app` this needs (so a test can pass a fake).
export interface PathApp {
  commandLine: { hasSwitch(name: string): boolean };
  setPath(name: string, path: string): void;
}

export function applyStoreUserData(
  app: PathApp,
  options: { proc?: { windowsStore?: boolean }; env?: Env; home?: string } = {},
): string | null {
  const env = options.env ?? process.env;
  if (!isStoreEdition(options.proc ?? process, env)) return null;
  if (app.commandLine.hasSwitch('user-data-dir')) return null;
  const dir = storeUserDataDir(env, options.home ?? homedir());
  mkdirSync(dir, { recursive: true });
  app.setPath('userData', dir);
  // Electron fills these from the default userData when it starts; set them again so they follow
  // the move
  for (const [name, path] of [
    ['sessionData', dir],
    ['crashDumps', join(dir, 'Crashpad')],
  ] as const) {
    try {
      app.setPath(name, path);
    } catch {
      // an Electron version without that name: the default is harmless
    }
  }
  return dir;
}
