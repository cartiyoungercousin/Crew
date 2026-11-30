import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  lookForNewerVersion,
  semverGt,
  VERSION_URL,
  type Fetcher,
  type FetchResponse,
} from './versionCheck';

const answer = (body: unknown, ok = true): FetchResponse => ({ ok, json: async () => body });

describe('semverGt', () => {
  it('compares numerically', () => {
    expect(semverGt('0.1.8', '0.1.7')).toBe(true);
    expect(semverGt('0.1.10', '0.1.9')).toBe(true);
    expect(semverGt('1.0.0', '0.9.9')).toBe(true);
    expect(semverGt('0.1.7', '0.1.7')).toBe(false);
    expect(semverGt('0.1.6', '0.1.7')).toBe(false);
    expect(semverGt('nope', '0.1.7')).toBe(false);
  });
});

describe('lookForNewerVersion', () => {
  it('makes one GET of the pinned address with no cookies', async () => {
    const fetcher = vi.fn<Fetcher>(async () => answer({ version: '0.1.8' }));
    expect(await lookForNewerVersion(fetcher, '0.1.7')).toEqual({ latest: '0.1.8', newer: true });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]![0]).toBe(VERSION_URL);
    expect(fetcher.mock.calls[0]![1].credentials).toBe('omit');
  });

  it('says not newer for the same version', async () => {
    const r = await lookForNewerVersion(async () => answer({ version: '0.1.7' }), '0.1.7');
    expect(r).toEqual({ latest: '0.1.7', newer: false });
  });

  it('turns a failure, a bad status and a bad body into an error', async () => {
    const bad = async () => Promise.reject(new Error('x'));
    expect('error' in (await lookForNewerVersion(bad, '0.1.7'))).toBe(true);
    expect('error' in (await lookForNewerVersion(async () => answer({}, false), '0.1.7'))).toBe(
      true,
    );
    expect(
      'error' in (await lookForNewerVersion(async () => answer({ version: 'x' }), '0.1.7')),
    ).toBe(true);
  });

  it('gives up after the timeout', async () => {
    const hang: Fetcher = (_url, init) =>
      new Promise((_resolve, reject) =>
        init.signal.addEventListener('abort', () => reject(new Error('aborted'))),
      );
    expect('error' in (await lookForNewerVersion(hang, '0.1.7', 20))).toBe(true);
  });

  it('the site publishes a version no newer than the one the app ships with', () => {
    const root = join(__dirname, '..', '..');
    // the website is not part of the public repository
    if (!existsSync(join(root, 'site/version.json'))) return;
    const site = JSON.parse(readFileSync(join(root, 'site/version.json'), 'utf8')) as {
      version: string;
    };
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(semverGt(site.version, pkg.version)).toBe(false);
  });
});
