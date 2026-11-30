import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { musicTrackUrl } from '@shared/music/types';
import { MusicLibrary } from './musicLibrary';
import { makeTempDir, put, wavBytes } from './musicFixtures';
import { createMusicHandler, trackIdOfUrl } from './musicServer';

const dirs: string[] = [];
function dir(): string {
  const d = makeTempDir();
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

async function setup() {
  const root = dir();
  const wav = wavBytes(0.5);
  put(root, 'one.wav', wav);
  put(root, 'two.mp3', Buffer.alloc(300, 7));
  const library = new MusicLibrary(() => root);
  const view = await library.view();
  const handler = createMusicHandler((id) => library.lookup(id));
  const id = (title: string): string => view.tracks.find((t) => t.title === title)!.id;
  const get = (url: string, headers: Record<string, string> = {}, method = 'GET') =>
    handler(new Request(url, { method, headers }));
  return { root, library, handler, id, get, wav };
}

describe('trackIdOfUrl', () => {
  const id = '0123456789abcdef';
  it('accepts exactly crew-music://lib/<id>', () => {
    expect(trackIdOfUrl(`crew-music://lib/${id}`)).toBe(id);
    expect(trackIdOfUrl(`crew-music://lib/${id}/`)).toBe(id);
  });

  it('refuses paths, traversal, other hosts, credentials, ports and other schemes', () => {
    const bad = [
      'crew-music://lib/',
      'crew-music://lib',
      `crew-music://lib/${id}/extra`,
      `crew-music://lib/${id}/../${id}`.replace(`/${id}/../${id}`, '/..'),
      'crew-music://lib/..',
      'crew-music://lib/../../etc/passwd',
      'crew-music://lib/%2e%2e%2f%2e%2e%2fsecret.mp3',
      'crew-music://lib/C:/Windows/win.ini',
      'crew-music://lib/..%5C..%5Csecret.mp3',
      'crew-music://lib/song.mp3',
      `crew-music://other/${id}`,
      `crew-music://user:pw@lib/${id}`,
      `crew-music://lib:81/${id}`,
      `crew-asset://lib/${id}`,
      `https://lib/${id}`,
      `crew-music://lib/${id.toUpperCase()}`,
      `crew-music://lib/${id}?x=1`,
      'not a url',
    ];
    for (const url of bad) expect(trackIdOfUrl(url), url).toBeNull();
  });
});

describe('the music route', () => {
  it('serves a listed song with its type and length', async () => {
    const t = await setup();
    const response = await t.get(musicTrackUrl(t.id('one')));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('audio/wav');
    expect(response.headers.get('content-length')).toBe(String(t.wav.length));
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Buffer.from(await response.arrayBuffer()).equals(t.wav)).toBe(true);
  });

  it('answers a byte range so the music can seek', async () => {
    const t = await setup();
    const response = await t.get(musicTrackUrl(t.id('one')), { Range: 'bytes=10-19' });
    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe(`bytes 10-19/${t.wav.length}`);
    expect(Buffer.from(await response.arrayBuffer()).equals(t.wav.subarray(10, 20))).toBe(true);
    const bad = await t.get(musicTrackUrl(t.id('one')), { Range: `bytes=${t.wav.length + 5}-` });
    expect(bad.status).toBe(416);
  });

  it('answers HEAD without a body and OPTIONS for CORS, and refuses writes', async () => {
    const t = await setup();
    const head = await t.get(musicTrackUrl(t.id('two')), {}, 'HEAD');
    expect(head.status).toBe(200);
    expect(head.headers.get('content-length')).toBe('300');
    expect(head.headers.get('content-type')).toBe('audio/mpeg');
    expect((await t.get(musicTrackUrl(t.id('two')), {}, 'OPTIONS')).status).toBe(204);
    expect((await t.get(musicTrackUrl(t.id('two')), {}, 'POST')).status).toBe(405);
    expect((await t.get(musicTrackUrl(t.id('two')), {}, 'DELETE')).status).toBe(405);
  });

  it('answers 404 for an id the scan did not list, and 400 for anything that is not an id', async () => {
    const t = await setup();
    expect((await t.get('crew-music://lib/ffffffffffffffff')).status).toBe(404);
    for (const url of [
      'crew-music://lib/..%2f..%2fsecret.mp3',
      'crew-music://lib/../../secret.mp3',
      `crew-music://lib/${t.id('one')}/../../x`,
      'crew-music://lib/C:%5CWindows%5Cwin.ini',
      'crew-music://lib/secret.mp3',
    ]) {
      expect((await t.get(url)).status, url).toBe(400);
    }
  });

  it('never serves a file that was not in the scan, even one inside the folder', async () => {
    const t = await setup();
    put(t.root, 'added-later.wav', wavBytes());
    const view = await new MusicLibrary(() => t.root).view();
    const lateId = view.tracks.find((x) => x.title === 'added-later')!.id;
    // the first library never rescanned, so it does not know that id
    expect((await t.get(musicTrackUrl(lateId))).status).toBe(404);
  });

  it('refuses a song whose file was swapped for a link that leads out of the folder after the scan', async () => {
    const t = await setup();
    const outside = dir();
    const secret = put(outside, 'secret.wav', wavBytes());
    const target = join(t.root, 'one.wav');
    rmSync(target);
    try {
      symlinkSync(secret, target, 'file');
    } catch {
      return; // links need a privilege on Windows: nothing to swap here
    }
    const response = await t.get(musicTrackUrl(t.id('one')));
    expect(response.status).toBe(403);
  });

  it('answers 404 when the file was deleted after the scan', async () => {
    const t = await setup();
    rmSync(join(t.root, 'two.mp3'));
    expect((await t.get(musicTrackUrl(t.id('two')))).status).toBe(404);
    mkdirSync(join(t.root, 'x'), { recursive: true });
    writeFileSync(join(t.root, 'one.wav'), wavBytes());
    expect((await t.get(musicTrackUrl(t.id('one')))).status).toBe(200);
  });

  it('a folder picked while the old one is still being scanned gets ITS songs, and the old scan does not win', async () => {
    const a = dir();
    const b = dir();
    put(a, 'from-a.wav', wavBytes());
    put(b, 'from-b.wav', wavBytes());
    let folder = a;
    const library = new MusicLibrary(() => folder);
    const first = library.view(); // the window asks at launch: a scan of A starts
    folder = b; // the user picks B before it finished
    const picked = await library.rescan();
    expect(picked.view.tracks.map((t) => t.title)).toEqual(['from-b']);
    await first;
    expect((await library.view()).tracks.map((t) => t.title)).toEqual(['from-b']);
    const handler = createMusicHandler((id) => library.lookup(id));
    const bId = picked.view.tracks[0]!.id;
    expect((await handler(new Request(musicTrackUrl(bId)))).status).toBe(200);
  });

  it('serves nothing when no folder is chosen', async () => {
    const library = new MusicLibrary(() => '');
    await library.view();
    const handler = createMusicHandler((id) => library.lookup(id));
    expect((await handler(new Request('crew-music://lib/0123456789abcdef'))).status).toBe(404);
  });
});
