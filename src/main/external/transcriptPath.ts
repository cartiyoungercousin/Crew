// Which files Crew may read as a terminal session's transcript

import { realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { extname, isAbsolute, join, relative } from 'node:path';

/** The folder transcripts must be under */
export function transcriptRoot(
  env: Record<string, string | undefined> = process.env,
  home: string = homedir(),
): string {
  const configured = env.CLAUDE_CONFIG_DIR;
  const base =
    configured !== undefined && configured.trim() !== '' ? configured : join(home, '.claude');
  return join(base, 'projects');
}

export type TranscriptPathCheck =
  | { ok: true; realPath: string }
  | { ok: false; reason: 'invalid' | 'missing' | 'outside' | 'not_file' };

export function isInside(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

export async function checkTranscriptPath(
  candidate: unknown,
  root: string,
): Promise<TranscriptPathCheck> {
  if (typeof candidate !== 'string' || candidate === '' || candidate.length > 4096) {
    return { ok: false, reason: 'invalid' };
  }
  if (candidate.includes('\0') || !isAbsolute(candidate)) return { ok: false, reason: 'invalid' };
  if (extname(candidate).toLowerCase() !== '.jsonl') return { ok: false, reason: 'invalid' };
  // A network path (\\host\share\x.jsonl) is not looked up: Windows would contact that host.
  if (process.platform === 'win32' && /^[\\/]{2}/.test(candidate) && !/^[\\/]{2}/.test(root))
    return { ok: false, reason: 'outside' };
  let rootReal: string;
  let fileReal: string;
  try {
    rootReal = await realpath(root);
  } catch {
    return { ok: false, reason: 'outside' }; // no projects folder: nothing is allowed
  }
  try {
    fileReal = await realpath(candidate);
  } catch {
    return { ok: false, reason: 'missing' };
  }
  if (!isInside(rootReal, fileReal)) return { ok: false, reason: 'outside' };
  if (extname(fileReal).toLowerCase() !== '.jsonl') return { ok: false, reason: 'outside' };
  try {
    if (!(await stat(fileReal)).isFile()) return { ok: false, reason: 'not_file' };
  } catch {
    return { ok: false, reason: 'missing' };
  }
  return { ok: true, realPath: fileReal };
}

const PROJECT_DIR_MAX = 200;

export function encodeProjectDir(cwd: string): string {
  return cwd.replace(/[^A-Za-z0-9]/g, '-');
}

export function projectDirMayHold(dirName: string, folder: string): boolean {
  const want = encodeProjectDir(folder.replace(/[\\/]+$/, '')).toLowerCase();
  const have = dirName.toLowerCase();
  if (want === '') return false;
  const head = have.slice(0, PROJECT_DIR_MAX);
  if (want.length >= PROJECT_DIR_MAX) return head === want.slice(0, PROJECT_DIR_MAX);
  return have === want || (have.startsWith(want) && have[want.length] === '-');
}
