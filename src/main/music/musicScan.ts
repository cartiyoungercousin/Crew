import { createHash } from 'node:crypto';
import { readdir, realpath, stat } from 'node:fs/promises';
import { extname, isAbsolute, join, parse, resolve, sep } from 'node:path';
import { isPlainPath, SENSITIVE_SEGMENTS } from '@shared/deliverables/safePath';
import {
  MAX_MUSIC_TRACKS,
  MUSIC_EXTENSIONS,
  type MusicLibraryView,
  type MusicTrackInfo,
} from '@shared/music/types';
import { readSongTags } from './musicTags';

export interface ScannedFile {
  file: string;
  size: number;
  ext: string;
}

export interface ScanResult {
  view: MusicLibraryView;
  root: string;
  files: ReadonlyMap<string, ScannedFile>;
}

const TAG_CONCURRENCY = 6;

export function isMusicExtension(ext: string): boolean {
  return (MUSIC_EXTENSIONS as readonly string[]).includes(ext.toLowerCase());
}

// Is `file` strictly inside `root`? Both are resolved first; comparison ignores case on Windows.
export function isInsideFolder(root: string, file: string): boolean {
  const caseless = process.platform === 'win32' || process.platform === 'darwin';
  const norm = (p: string): string => (caseless ? resolve(p).toLowerCase() : resolve(p));
  const base = norm(root);
  const target = norm(file);
  return target !== base && target.startsWith(base.endsWith(sep) ? base : base + sep);
}

/** The id of a song: 16 hex digits of a hash of its path inside the folder (forward slashes) */
export function trackIdFor(relativePath: string): string {
  return createHash('sha1').update(relativePath, 'utf8').digest('hex').slice(0, 16);
}

export function titleFromFileName(name: string): string {
  const base = name.slice(0, name.length - extname(name).length);
  const text = base.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  return text === '' ? name : text;
}

export async function checkMusicFolder(
  folder: unknown,
  forbidden: readonly string[] = [],
): Promise<{ ok: true; folder: string } | { ok: false; error: string }> {
  if (!isPlainPath(folder) || !isAbsolute(folder)) {
    return { ok: false, error: 'That is not a folder path.' };
  }
  let real: string;
  try {
    real = await realpath(folder);
    if (!(await stat(real)).isDirectory()) return { ok: false, error: 'That is not a folder.' };
  } catch {
    return { ok: false, error: 'That folder could not be opened.' };
  }
  if (parse(real).root === real || parse(folder).root === resolve(folder)) {
    return { ok: false, error: 'Pick a folder with your music in it, not a whole drive.' };
  }
  const segments = real.replace(/\\/g, '/').split('/');
  if (segments.some((s) => SENSITIVE_SEGMENTS.has(s.toLowerCase()))) {
    return { ok: false, error: 'That folder holds settings or keys, not music.' };
  }
  for (const other of forbidden) {
    if (other !== '' && (isInsideFolder(other, real) || isInsideFolder(real, other))) {
      return { ok: false, error: 'That is a folder Crew keeps its own data in.' };
    }
    if (other !== '' && resolve(other).toLowerCase() === real.toLowerCase()) {
      return { ok: false, error: 'That is a folder Crew keeps its own data in.' };
    }
  }
  return { ok: true, folder };
}

interface Found {
  rel: string;
  name: string;
  file: string;
}

async function collect(
  root: string,
  dir: string,
  prefix: string,
  depth: number,
  out: Found[],
): Promise<void> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }),
  );
  for (const entry of entries) {
    if (out.length > MAX_MUSIC_TRACKS) return;
    const name = entry.name;
    if (name.startsWith('.') || SENSITIVE_SEGMENTS.has(name.toLowerCase())) continue;
    const full = join(dir, name);
    const rel = prefix === '' ? name : `${prefix}/${name}`;
    if (entry.isDirectory() || entry.isSymbolicLink()) {
      let real: string;
      try {
        real = await realpath(full);
        const info = await stat(real);
        if (info.isDirectory()) {
          if (depth < 1 && isInsideFolder(root, real))
            await collect(root, full, rel, depth + 1, out);
          continue;
        }
        if (!info.isFile()) continue;
      } catch {
        continue;
      }
      if (!isMusicExtension(extname(name)) || !isInsideFolder(root, real)) continue;
      out.push({ rel, name, file: real });
    } else if (entry.isFile() && isMusicExtension(extname(name))) {
      out.push({ rel, name, file: full });
    }
  }
}

// Look at a folder. `folder` '' or a missing folder gives an empty library with the matching state.
export async function scanMusicFolder(folder: string): Promise<ScanResult> {
  const none = (state: MusicLibraryView['state']): ScanResult => ({
    view: { state, folder, tracks: [], truncated: false },
    root: '',
    files: new Map(),
  });
  if (folder === '') return none('none');
  let root: string;
  try {
    root = await realpath(folder);
    if (!(await stat(root)).isDirectory()) return none('missing');
  } catch {
    return none('missing');
  }

  const found: Found[] = [];
  await collect(root, root, '', 0, found);
  const truncated = found.length > MAX_MUSIC_TRACKS;
  const listed = found.slice(0, MAX_MUSIC_TRACKS);

  const files = new Map<string, ScannedFile>();
  const tracks: MusicTrackInfo[] = new Array<MusicTrackInfo>(listed.length);
  const valid: boolean[] = new Array<boolean>(listed.length).fill(false);
  let next = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const i = next++;
      if (i >= listed.length) return;
      const item = listed[i]!;
      try {
        const info = await stat(item.file);
        if (!info.isFile() || info.size === 0) continue;
        const ext = extname(item.name).toLowerCase();
        const tags = await readSongTags(item.file, ext);
        tracks[i] = {
          id: trackIdFor(item.rel),
          title: tags.title ?? titleFromFileName(item.name),
          artist: tags.artist ?? null,
        };
        valid[i] = true;
        files.set(tracks[i]!.id, { file: item.file, size: info.size, ext });
      } catch {
        // an unreadable file is simply not listed
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(TAG_CONCURRENCY, listed.length) }, worker));

  const list = tracks.filter((_, i) => valid[i]);
  return {
    view: { state: list.length > 0 ? 'ready' : 'empty', folder, tracks: list, truncated },
    root,
    files,
  };
}
