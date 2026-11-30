import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  contentTypeFor,
  isInside,
  parseRange,
  resolveAssetUrl,
  type AssetRoots,
} from './assetResolve';
import { createAssetHandler, type AssetHandler } from './assetServer';

let dir: string;
let roots: AssetRoots;
let handler: AssetHandler;
const bytes = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 251));

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'crew-assets-'));
  const assets = join(dir, 'assets');
  const user = join(dir, 'user-characters');
  mkdirSync(join(assets, 'audio/music'), { recursive: true });
  mkdirSync(join(assets, 'incoming/music'), { recursive: true });
  mkdirSync(user, { recursive: true });
  writeFileSync(join(assets, 'manifest.json'), '{"version":1}');
  writeFileSync(join(assets, 'audio/music/track.mp3'), bytes);
  writeFileSync(join(assets, 'incoming/music/raw.mp3'), bytes);
  writeFileSync(join(assets, '.secret'), 'x');
  writeFileSync(join(dir, 'outside.txt'), 'outside the root');
  mkdirSync(join(user, 'cat'), { recursive: true });
  writeFileSync(join(user, 'cat', 'cat.vrm'), 'vrm');
  writeFileSync(join(user, 'cat', 'notes.txt'), 'notes');
  writeFileSync(join(user, 'cat.vrm'), 'vrm');
  try {
    // Needs privileges on Windows; the symlink test is skipped when it cannot be created
    symlinkSync(join(dir, 'outside.txt'), join(assets, 'link.txt'));
  } catch {
    // ignore
  }
  roots = { assets, user };
  handler = createAssetHandler(roots);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const get = (path: string, headers: Record<string, string> = {}, method = 'GET') =>
  handler(new Request(`crew-asset://${path}`, { method, headers }));

describe('resolveAssetUrl', () => {
  const r = (url: string) => resolveAssetUrl(url, { assets: '/srv/assets', user: '/srv/user' });

  it('maps urls to files under the roots', () => {
    expect(r('crew-asset://manifest.json')).toMatchObject({
      ok: true,
      file: resolve('/srv/assets/manifest.json'),
    });
    // Chromium reports a host-only url with a trailing slash
    expect(r('crew-asset://manifest.json/')).toMatchObject({
      ok: true,
      file: resolve('/srv/assets/manifest.json'),
    });
    expect(r('crew-asset://audio/music/a%20b.mp3')).toMatchObject({
      ok: true,
      file: resolve('/srv/assets/audio/music/a b.mp3'),
    });
    expect(r('crew-asset://user/cat/cat.vrm')).toMatchObject({
      ok: true,
      root: 'user',
      file: resolve('/srv/user/cat/cat.vrm'),
    });
  });

  it('serves the owner’s characters folder as <id>/<model|definition|image> and nothing else', () => {
    for (const ok of [
      'crew-asset://user/my-ember-3fa9/my-ember-3fa9.glb',
      'crew-asset://user/my-ember-3fa9/my-ember-3fa9.char.json',
      'crew-asset://user/my-ember-3fa9/portrait.png',
      'crew-asset://user/old_one/My%20Model.vrm',
    ]) {
      expect(r(ok), ok).toMatchObject({ ok: true, root: 'user' });
    }
    for (const bad of [
      'crew-asset://user/cat.vrm',
      'crew-asset://user/my-ember-3fa9/sub/model.glb', // a third level
      'crew-asset://user/My-Ember/model.glb', // not a character id
      'crew-asset://user/-x/model.glb',
      'crew-asset://user/my-ember-3fa9/model.exe',
      'crew-asset://user/my-ember-3fa9/model', // no type
      'crew-asset://user/my-ember-3fa9/.char.json', // dot-file
      'crew-asset://user/my-ember-3fa9/notes.txt',
      'crew-asset://user/my-ember-3fa9/..%2f..%2fcrew.db',
      'crew-asset://user/my-ember-3fa9/c%3a/model.glb',
      'crew-asset://user/my-ember-3fa9/a%5cb.glb', // a backslash in the name
      'crew-asset://user/my-ember-3fa9//model.glb',
    ]) {
      expect(r(bad).ok, bad).toBe(false);
    }
    // (An encoded `..` is collapsed by the URL parser before we see it
    expect(r('crew-asset://user/my-ember-3fa9/%2e%2e/other/model.glb')).toMatchObject({
      ok: true,
      file: resolve('/srv/user/other/model.glb'),
    });
    // The folder a character lives in is never served as a directory listing either.
    expect(r('crew-asset://user/my-ember-3fa9').ok).toBe(false);
    expect(r('crew-asset://user/my-ember-3fa9/').ok).toBe(false);
  });

  it('rejects traversal in every spelling the URL parser leaves alone', () => {
    const bad = [
      'crew-asset://audio/..%2f..%2fpackage.json',
      'crew-asset://audio%2f..%2f..%2fpackage.json',
      'crew-asset://audio/music/..%5c..%5cx',
      'crew-asset://audio/music/%5c..%5cx',
      'crew-asset://user/..%2fassets%2fmanifest.json',
      'crew-asset://audio//music/x.mp3',
      'crew-asset://textures/C:/Windows/win.ini',
      'crew-asset://textures/c%3a/Windows/win.ini',
    ];
    for (const url of bad) expect(r(url).ok, url).toBe(false);
  });

  it('keeps dot-segments that the URL parser collapses inside their root', () => {
    // new URL() resolves these before our code sees them
    const collapsed = [
      'crew-asset://audio/../../etc/passwd',
      'crew-asset://audio/%2e%2e/%2e%2e/package.json',
      'crew-asset://audio/./x.mp3',
      'crew-asset://user/../assets/manifest.json',
    ];
    for (const url of collapsed) {
      const result = r(url);
      if (!result.ok) continue;
      const root = result.root === 'user' ? '/srv/user' : '/srv/assets';
      expect(isInside(root, result.file), url).toBe(true);
    }
  });

  it('rejects dot-files, incoming/, bad escapes, NUL and other schemes', () => {
    expect(r('crew-asset://audio/.hidden').ok).toBe(false);
    expect(r('crew-asset://incoming/music/raw.mp3').ok).toBe(false);
    expect(r('crew-asset://audio/Incoming/x.mp3').ok).toBe(false);
    expect(r('crew-asset://audio/%zz').ok).toBe(false);
    expect(r('crew-asset://audio/x%00.mp3').ok).toBe(false);
    expect(r('file:///etc/passwd').ok).toBe(false);
    expect(r('crew-asset://').ok).toBe(false);
    expect(r('crew-asset://user').ok).toBe(false);
    expect(r('not a url').ok).toBe(false);
  });
});

describe('parseRange / contentTypeFor', () => {
  it('parses single byte ranges', () => {
    expect(parseRange('bytes=0-99', 1000)).toEqual({ kind: 'range', start: 0, end: 99 });
    expect(parseRange('bytes=900-', 1000)).toEqual({ kind: 'range', start: 900, end: 999 });
    expect(parseRange('bytes=-100', 1000)).toEqual({ kind: 'range', start: 900, end: 999 });
    expect(parseRange('bytes=990-5000', 1000)).toEqual({ kind: 'range', start: 990, end: 999 });
    expect(parseRange('bytes=2000-', 1000)).toEqual({ kind: 'unsatisfiable' });
    expect(parseRange('bytes=5-2', 1000)).toEqual({ kind: 'unsatisfiable' });
    expect(parseRange('bytes=-0', 1000)).toEqual({ kind: 'unsatisfiable' });
  });

  it('ignores ranges it does not understand', () => {
    expect(parseRange(null, 10)).toEqual({ kind: 'none' });
    expect(parseRange('bytes=0-1,5-6', 10)).toEqual({ kind: 'none' });
    expect(parseRange('items=0-1', 10)).toEqual({ kind: 'none' });
    expect(parseRange('bytes=-', 10)).toEqual({ kind: 'none' });
  });

  it('knows the content types it serves', () => {
    expect(contentTypeFor('a.mp3')).toBe('audio/mpeg');
    expect(contentTypeFor('a.OGG')).toBe('audio/ogg');
    expect(contentTypeFor('a.glb')).toBe('model/gltf-binary');
    expect(contentTypeFor('a.jpg')).toBe('image/jpeg');
    expect(contentTypeFor('a.weird')).toBe('application/octet-stream');
  });
});

describe('asset handler', () => {
  it('serves a whole file with CORS and range headers', async () => {
    const res = await get('manifest.json');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json');
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('accept-ranges')).toBe('bytes');
    expect(await res.json()).toEqual({ version: 1 });
  });

  it('answers a Range request with 206 and exactly those bytes', async () => {
    const res = await get('audio/music/track.mp3', { Range: 'bytes=100-199' });
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe('bytes 100-199/1000');
    expect(res.headers.get('content-length')).toBe('100');
    expect(Buffer.from(await res.arrayBuffer()).equals(bytes.subarray(100, 200))).toBe(true);

    const tail = await get('audio/music/track.mp3', { Range: 'bytes=-10' });
    expect(tail.status).toBe(206);
    expect(Buffer.from(await tail.arrayBuffer()).equals(bytes.subarray(990))).toBe(true);

    const open = await get('audio/music/track.mp3', { Range: 'bytes=0-' });
    expect(open.headers.get('content-range')).toBe('bytes 0-999/1000');
  });

  it('answers an unsatisfiable range with 416', async () => {
    const res = await get('audio/music/track.mp3', { Range: 'bytes=5000-' });
    expect(res.status).toBe(416);
    expect(res.headers.get('content-range')).toBe('bytes */1000');
  });

  it('supports HEAD (no body) and OPTIONS, refuses other methods', async () => {
    const head = await get('audio/music/track.mp3', {}, 'HEAD');
    expect(head.status).toBe(200);
    expect(head.headers.get('content-length')).toBe('1000');
    expect(await head.text()).toBe('');
    expect((await get('manifest.json', {}, 'OPTIONS')).status).toBe(204);
    expect((await get('manifest.json', {}, 'POST')).status).toBe(405);
  });

  it('serves user files from the user root', async () => {
    const res = await get('user/cat/cat.vrm');
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('vrm');
    // only inside a character folder, only a model / definition / image
    expect((await get('user/cat.vrm')).status).toBe(403);
    expect((await get('user/cat/notes.txt')).status).toBe(403);
    expect((await get('user/cat/missing.glb')).status).toBe(404);
  });

  it('refuses traversal, incoming/, dot-files and directories', async () => {
    expect((await get('audio/%2e%2e/%2e%2e/outside.txt')).status).toBe(404); // collapsed to audio/outside.txt
    expect((await get('audio/..%2f..%2foutside.txt')).status).toBe(403);
    expect((await get('incoming/music/raw.mp3')).status).toBe(403);
    expect((await get('.secret')).status).toBe(403);
    expect((await get('audio/music')).status).toBe(404);
    expect((await get('audio/music/missing.mp3')).status).toBe(404);
  });

  it('refuses a symlink that leaves the root (when symlinks can be created)', async () => {
    const res = await get('link.txt');
    // 404 when the symlink could not be created on this machine, 403 when it exists
    expect([403, 404]).toContain(res.status);
    expect(await res.text()).not.toContain('outside the root');
  });
});
