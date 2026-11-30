import { mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MAX_MUSIC_TRACKS } from '@shared/music/types';
import { makeTempDir, mp3WithId3, put, wavBytes } from './musicFixtures';
import {
  checkMusicFolder,
  isInsideFolder,
  isMusicExtension,
  scanMusicFolder,
  titleFromFileName,
  trackIdFor,
} from './musicScan';

const dirs: string[] = [];
function dir(): string {
  const d = makeTempDir();
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tryLink(target: string, path: string, type: 'dir' | 'file'): boolean {
  try {
    symlinkSync(target, path, type === 'dir' ? 'junction' : 'file');
    return true;
  } catch {
    return false;
  }
}

describe('scanMusicFolder', () => {
  it('lists audio files of every supported type, sorted, with titles from tags or file names', async () => {
    const root = dir();
    put(root, '02 second_song.mp3', mp3WithId3('Tagged Title', 'Some Band'));
    put(root, '01 first.wav', wavBytes());
    put(root, '10 tenth.ogg');
    for (const ext of ['m4a', 'aac', 'opus', 'flac']) put(root, `${ext}.${ext}`);
    put(root, 'notes.txt');
    put(root, 'cover.jpg');
    put(root, 'song.mp3.exe');
    const scan = await scanMusicFolder(root);
    expect(scan.view.state).toBe('ready');
    const titles = scan.view.tracks.map((t) => t.title);
    // file-name order, numbers by value: the tagged song is "02 second_song.mp3"
    expect(titles).toEqual(['01 first', 'Tagged Title', '10 tenth', 'aac', 'flac', 'm4a', 'opus']);
    const tagged = scan.view.tracks.find((t) => t.title === 'Tagged Title');
    expect(tagged?.artist).toBe('Some Band');
    expect(scan.view.tracks.find((t) => t.title === 'aac')?.artist).toBeNull();
    expect(scan.files.size).toBe(7);
  });

  it('goes one level of subfolders down and no deeper', async () => {
    const root = dir();
    put(root, 'top.mp3');
    put(root, 'album/one.mp3');
    put(root, 'album/deeper/two.mp3');
    const scan = await scanMusicFolder(root);
    expect(scan.view.tracks.map((t) => t.title).sort()).toEqual(['one', 'top']);
  });

  it('skips hidden files and folders, and folders that hold keys or repositories', async () => {
    const root = dir();
    put(root, 'ok.mp3');
    put(root, '.hidden.mp3');
    put(root, '.git/x.mp3');
    put(root, '.ssh/y.mp3');
    put(root, 'node_modules/z.mp3');
    put(root, '.claude/w.mp3');
    const scan = await scanMusicFolder(root);
    expect(scan.view.tracks.map((t) => t.title)).toEqual(['ok']);
  });

  it('skips empty files and gives each song a stable id made from its path', async () => {
    const root = dir();
    put(root, 'empty.mp3', Buffer.alloc(0));
    put(root, 'a.mp3');
    put(root, 'sub/a.mp3');
    const first = await scanMusicFolder(root);
    const second = await scanMusicFolder(root);
    expect(first.view.tracks).toHaveLength(2);
    expect(new Set(first.view.tracks.map((t) => t.id)).size).toBe(2);
    expect(first.view.tracks.map((t) => t.id)).toEqual(second.view.tracks.map((t) => t.id));
    expect(first.view.tracks[0]!.id).toMatch(/^[0-9a-f]{16}$/);
    // the id is made from the path inside the folder (forward slashes), so the top-level a.mp3 and
    // sub/a.mp3 differ
    const ids = first.view.tracks.map((t) => t.id);
    expect(ids).toContain(trackIdFor('a.mp3'));
    expect(ids).toContain(trackIdFor('sub/a.mp3'));
  });

  it('reports a missing folder, an empty one, and no folder at all', async () => {
    const root = dir();
    expect((await scanMusicFolder(join(root, 'gone'))).view.state).toBe('missing');
    expect((await scanMusicFolder(root)).view.state).toBe('empty');
    put(root, 'readme.txt');
    expect((await scanMusicFolder(root)).view.state).toBe('empty');
    const none = await scanMusicFolder('');
    expect(none.view.state).toBe('none');
    expect(none.files.size).toBe(0);
  });

  it('a file given instead of a folder counts as missing', async () => {
    const root = dir();
    const file = put(root, 'a.mp3');
    expect((await scanMusicFolder(file)).view.state).toBe('missing');
  });

  it('caps the list and says it was cut', async () => {
    const root = dir();
    for (let i = 0; i < MAX_MUSIC_TRACKS + 5; i++)
      put(root, `s${String(i).padStart(5, '0')}.mp3`, 'x');
    const scan = await scanMusicFolder(root);
    expect(scan.view.tracks).toHaveLength(MAX_MUSIC_TRACKS);
    expect(scan.view.truncated).toBe(true);
  });

  it('never lists a link that leads out of the folder', async () => {
    const outside = dir();
    put(outside, 'secret.mp3');
    put(outside, 'album/inside-secret.mp3');
    const root = dir();
    put(root, 'ok.mp3');
    const fileLinked = tryLink(join(outside, 'secret.mp3'), join(root, 'link.mp3'), 'file');
    const dirLinked = tryLink(join(outside, 'album'), join(root, 'linkdir'), 'dir');
    const scan = await scanMusicFolder(root);
    expect(scan.view.tracks.map((t) => t.title)).toEqual(['ok']);
    if (!fileLinked && !dirLinked) expect(true).toBe(true); // links not allowed here: nothing to refuse
  });

  it('keeps a link that stays inside the folder', async () => {
    const root = dir();
    put(root, 'real/song.mp3');
    mkdirSync(join(root, 'other'));
    const linked = tryLink(
      join(root, 'real', 'song.mp3'),
      join(root, 'other', 'again.mp3'),
      'file',
    );
    const scan = await scanMusicFolder(root);
    const titles = scan.view.tracks.map((t) => t.title);
    expect(titles).toContain('song');
    if (linked) expect(titles).toContain('again');
  });
});

describe('helpers', () => {
  it('knows the audio extensions, any case', () => {
    for (const ext of ['.mp3', '.M4A', '.aac', '.ogg', '.opus', '.FLAC', '.wav']) {
      expect(isMusicExtension(ext), ext).toBe(true);
    }
    for (const ext of ['.txt', '.exe', '.mp4', '.mp3x', '', '.wma']) {
      expect(isMusicExtension(ext), ext).toBe(false);
    }
  });

  it('titleFromFileName drops the extension and reads underscores as spaces', () => {
    expect(titleFromFileName('my_song.mp3')).toBe('my song');
    expect(titleFromFileName('01 - Intro.FLAC')).toBe('01 - Intro');
    expect(titleFromFileName('.mp3')).toBe('.mp3');
  });

  it('isInsideFolder is strict about the folder itself and look-alike names', () => {
    const root = join(process.cwd(), 'music');
    expect(isInsideFolder(root, join(root, 'a.mp3'))).toBe(true);
    expect(isInsideFolder(root, join(root, 'sub', 'a.mp3'))).toBe(true);
    expect(isInsideFolder(root, root)).toBe(false);
    expect(isInsideFolder(root, `${root}-other/a.mp3`)).toBe(false);
    expect(isInsideFolder(root, join(root, '..', 'a.mp3'))).toBe(false);
    expect(isInsideFolder(root, join(root, 'sub', '..', '..', 'x.mp3'))).toBe(false);
  });
});

describe('checkMusicFolder', () => {
  it('accepts an ordinary folder', async () => {
    const root = dir();
    expect(await checkMusicFolder(root)).toEqual({ ok: true, folder: root });
  });

  it('refuses things that are not a usable folder path', async () => {
    const root = dir();
    const file = put(root, 'a.mp3');
    for (const bad of [
      '',
      'relative/folder',
      '..',
      42,
      null,
      undefined,
      `${root}\u0000`,
      `${root}\nx`,
      join(root, 'missing'),
      file,
    ]) {
      const result = await checkMusicFolder(bad);
      expect(result.ok, String(bad)).toBe(false);
    }
  });

  it('refuses a whole drive or filesystem root', async () => {
    const root = process.platform === 'win32' ? 'C:\\' : '/';
    expect((await checkMusicFolder(root)).ok).toBe(false);
  });

  it('refuses folders that hold keys or settings, and Crew’s own data folder', async () => {
    const root = dir();
    mkdirSync(join(root, '.ssh'));
    mkdirSync(join(root, 'data', 'inner'), { recursive: true });
    expect((await checkMusicFolder(join(root, '.ssh'))).ok).toBe(false);
    expect((await checkMusicFolder(join(root, 'data'), [join(root, 'data')])).ok).toBe(false);
    expect((await checkMusicFolder(join(root, 'data', 'inner'), [join(root, 'data')])).ok).toBe(
      false,
    );
    expect((await checkMusicFolder(root, [join(root, 'data')])).ok).toBe(false); // it would contain Crew's data
  });
});
