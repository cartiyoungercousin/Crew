// The Microsoft Store package's configuration, checked from the files (nothing is built here)

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..', '..');
const read = (...parts: string[]) => readFileSync(join(root, ...parts), 'utf8');

interface IdentityModule {
  TEST_IDENTITY: Record<string, string>;
  mergeIdentity: (
    file: Record<string, unknown> | undefined,
    env: Record<string, string>,
  ) => Record<string, string>;
  identityProblems: (
    identity: Record<string, string>,
    options?: { allowPlaceholder?: boolean },
  ) => string[];
  builderOverrides: (identity: Record<string, string>) => string[];
}
const identity = (await import(
  /* @vite-ignore */ pathToFileURL(join(root, 'scripts', 'store', 'storeIdentity.mjs')).href
)) as IdentityModule;

/** The `appx:` block of electron-builder.yml (up to the next top-level key) */
function appxBlock(): string {
  const yml = read('electron-builder.yml');
  const match = /^appx:\n((?: {2}.*\n|\n|#.*\n)+)/m.exec(yml);
  if (!match) throw new Error('no appx block in electron-builder.yml');
  return match[1] as string;
}

function pngSize(path: string): { w: number; h: number } {
  const bytes = readFileSync(path);
  expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG');
  return { w: bytes.readUInt32BE(16), h: bytes.readUInt32BE(20) };
}

describe('the appx block of electron-builder.yml', () => {
  const block = appxBlock();

  it('keeps account-specific values out of the file (they come from store-identity.json or the environment)', () => {
    expect(block).not.toMatch(/^ {2}identityName:/m);
    expect(block).not.toMatch(/^ {2}publisher:/m);
    expect(block).not.toMatch(/^ {2}publisherDisplayName:/m);
  });

  it('asks for no capability beyond the runFullTrust that electron-builder always adds', () => {
    expect(block).not.toMatch(/^ {2}capabilities:/m);
  });

  it('sets the plate colour the tile pictures were designed for', () => {
    const plate = /export const PLATE = '(#[0-9A-Fa-f]{6})'/.exec(
      read('scripts', 'store', 'make-assets.mjs'),
    );
    expect(plate?.[1]).toBeTruthy();
    expect(block).toContain(`backgroundColor: '${plate?.[1]}'`);
  });

  it('declares the crew:// link handler in the manifest extensions, which exist as a file', () => {
    expect(block).toContain('customExtensionsPath: build/appx/extensions.xml');
    const xml = read('build', 'appx', 'extensions.xml');
    expect(xml).toContain('Category="windows.protocol"');
    expect(xml).toContain('<uap:Protocol Name="crew">');
  });

  it('names the artifact so it cannot be mistaken for the installer', () => {
    expect(block).toContain('artifactName: Crew-Store-${version}.${ext}');
  });
});

describe('Store policy points', () => {
  it('the app has no self-updater and the build publishes nothing', () => {
    const pkg = JSON.parse(read('package.json')) as { dependencies?: Record<string, string> };
    expect(Object.keys(pkg.dependencies ?? {})).not.toContain('electron-updater');
    expect(read('electron-builder.yml')).toMatch(/^publish: null$/m);
  });

  it('no main-process code uses an auto-updater or asks the Store edition to update itself', () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (/\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)) {
          if (/autoUpdater|electron-updater|checkForUpdates/.test(readFileSync(path, 'utf8')))
            offenders.push(path);
        }
      }
    };
    walk(join(root, 'src', 'main'));
    expect(offenders).toEqual([]);
  });

  it('npm run dist:store exists, does not sign, and the real identity file is git-ignored', () => {
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    expect(pkg.scripts['dist:store']).toBe('node scripts/store/dist-store.mjs');
    const script = read('scripts', 'store', 'dist-store.mjs');
    expect(script).toMatch(/CSC_\|WIN_CSC_/); // signing variables are removed for the Store build
    expect(read('.gitignore')).toMatch(/^store-identity\.json$/m);
    expect(existsSync(join(root, 'store-identity.example.json'))).toBe(true);
  });
});

describe('the Store pictures in build/appx', () => {
  const dir = join(root, 'build', 'appx');
  const base: Array<[string, number, number]> = [
    ['StoreLogo', 50, 50],
    ['Square44x44Logo', 44, 44],
    ['Square150x150Logo', 150, 150],
    ['Wide310x150Logo', 310, 150],
    ['SmallTile', 71, 71],
    ['LargeTile', 310, 310],
    ['SplashScreen', 620, 300],
  ];

  it('has every required picture at 100 percent and every scale at the right size', () => {
    for (const [name, w, h] of base) {
      expect(pngSize(join(dir, `${name}.png`))).toEqual({ w, h });
      for (const scale of [100, 125, 150, 200, 400]) {
        expect(pngSize(join(dir, `${name}.scale-${scale}.png`))).toEqual({
          w: Math.round((w * scale) / 100),
          h: Math.round((h * scale) / 100),
        });
      }
    }
  });

  it('has the unplated taskbar icons at each target size', () => {
    for (const size of [16, 24, 32, 48, 256]) {
      for (const form of ['', '_altform-unplated', '_altform-lightunplated']) {
        expect(pngSize(join(dir, `Square44x44Logo.targetsize-${size}${form}.png`))).toEqual({
          w: size,
          h: size,
        });
      }
    }
  });
});

describe('the Store identity rules (scripts/store/storeIdentity.mjs)', () => {
  const real = {
    identityName: '12345Acme.Crew',
    publisher: 'CN=ABCDEF01-2345-6789-ABCD-EF0123456789',
    publisherDisplayName: 'Acme Studio',
    applicationId: 'Crew',
  };

  it('accepts what Partner Center shows', () => {
    expect(identity.identityProblems(real)).toEqual([]);
  });

  it('refuses missing, malformed, example and test values for a real upload', () => {
    expect(identity.identityProblems({}).length).toBe(3);
    expect(identity.identityProblems({ ...real, publisher: 'ABC' })[0]).toMatch(
      /must start with CN=/,
    );
    expect(identity.identityProblems({ ...real, identityName: 'a b' })[0]).toMatch(/identityName/);
    expect(
      identity.identityProblems({ ...real, identityName: '12345Publisher.Crew' }).join(),
    ).toMatch(/example or test/);
    expect(identity.identityProblems(identity.TEST_IDENTITY).join()).toMatch(/example or test/);
  });

  it('lets the test identity through for --test builds', () => {
    expect(identity.identityProblems(identity.TEST_IDENTITY, { allowPlaceholder: true })).toEqual(
      [],
    );
  });

  it('merges the file and the environment (the environment wins) and defaults the application id', () => {
    const merged = identity.mergeIdentity(
      { identityName: 'FromFile.Crew', publisher: 'CN=file', publisherDisplayName: 'File' },
      { CREW_STORE_PUBLISHER: 'CN=env' },
    );
    expect(merged).toEqual({
      identityName: 'FromFile.Crew',
      publisher: 'CN=env',
      publisherDisplayName: 'File',
      applicationId: 'Crew',
    });
  });

  it('passes each value as one command-line argument (publisher contains an equals sign and names have spaces)', () => {
    expect(identity.builderOverrides({ ...real, publisherDisplayName: 'Acme Studio Ltd' })).toEqual(
      [
        '-c.appx.identityName=12345Acme.Crew',
        '-c.appx.publisher=CN=ABCDEF01-2345-6789-ABCD-EF0123456789',
        '-c.appx.publisherDisplayName=Acme Studio Ltd',
        '-c.appx.applicationId=Crew',
      ],
    );
  });
});
