import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyStoreUserData,
  crewHomeDir,
  isStoreEdition,
  storeUserDataDir,
  type PathApp,
} from './storeFlavor';
import { endpointPath } from './external/endpointFile';
import { shimPath } from './external/hookShim';

const roots: string[] = [];
function tempRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'crew-store-test-'));
  roots.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fakeApp(switches: string[] = []): PathApp & { paths: Record<string, string> } {
  const paths: Record<string, string> = {};
  return {
    paths,
    commandLine: { hasSwitch: (name) => switches.includes(name) },
    setPath: (name, path) => void (paths[name] = path),
  };
}

describe('isStoreEdition', () => {
  it('is true only with package identity (process.windowsStore)', () => {
    expect(isStoreEdition({ windowsStore: true }, {})).toBe(true);
    expect(isStoreEdition({ windowsStore: false }, {})).toBe(false);
    expect(isStoreEdition({}, {})).toBe(false);
  });
  it('can be forced for a test run of an unpacked build', () => {
    expect(isStoreEdition({}, { CREW_STORE_EDITION: '1' })).toBe(true);
    expect(isStoreEdition({}, { CREW_STORE_EDITION: '0' })).toBe(false);
  });
});

describe('Store edition folders', () => {
  it('lives under the profile root, not under AppData', () => {
    expect(storeUserDataDir({}, join('C:', 'Users', 'Ann Lee'))).toBe(
      join('C:', 'Users', 'Ann Lee', '.crew', 'data'),
    );
    expect(crewHomeDir({ CREW_HOME: join('D:', 'sandbox') }, 'ignored')).toBe(
      join('D:', 'sandbox'),
    );
  });

  it('puts the hook shim and endpoint.json (what Claude Code reads) in that folder', () => {
    const home = tempRoot();
    const dir = storeUserDataDir({}, home);
    expect(endpointPath(dir)).toBe(join(home, '.crew', 'data', 'endpoint.json'));
    expect(shimPath(dir, 'win32')).toBe(
      join(home, '.crew', 'data', 'crew-external-hook', 'hook.cmd'),
    );
    // the command stored in settings.json must still carry the marker that finds and removes Crew's
    // entries
    expect(shimPath(dir, 'win32').replace(/\\/g, '/')).toContain('crew-external-hook');
  });
});

describe('applyStoreUserData', () => {
  it('moves userData, sessionData and crashDumps in the Store edition', () => {
    const home = tempRoot();
    const app = fakeApp();
    const dir = applyStoreUserData(app, { proc: { windowsStore: true }, env: {}, home });
    expect(dir).toBe(join(home, '.crew', 'data'));
    expect(existsSync(dir as string)).toBe(true);
    expect(app.paths).toEqual({
      userData: join(home, '.crew', 'data'),
      sessionData: join(home, '.crew', 'data'),
      crashDumps: join(home, '.crew', 'data', 'Crashpad'),
    });
  });

  it('does nothing for the installer edition (its users keep %APPDATA%\\crew and their installed hooks)', () => {
    const home = tempRoot();
    const app = fakeApp();
    expect(applyStoreUserData(app, { proc: {}, env: {}, home })).toBeNull();
    expect(app.paths).toEqual({});
    expect(existsSync(join(home, '.crew'))).toBe(false);
  });

  it('respects --user-data-dir (throwaway profiles)', () => {
    const home = tempRoot();
    const app = fakeApp(['user-data-dir']);
    expect(applyStoreUserData(app, { proc: { windowsStore: true }, env: {}, home })).toBeNull();
    expect(app.paths).toEqual({});
  });

  it('keeps going when an Electron version does not know a path name', () => {
    const home = tempRoot();
    const app: PathApp = {
      commandLine: { hasSwitch: () => false },
      setPath: (name) => {
        if (name === 'sessionData') throw new Error('unknown path name');
      },
    };
    expect(applyStoreUserData(app, { proc: { windowsStore: true }, env: {}, home })).toBe(
      join(home, '.crew', 'data'),
    );
  });
});
