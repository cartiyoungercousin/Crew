import { open, readdir, stat } from 'node:fs/promises';
import { StringDecoder } from 'node:string_decoder';
import { join } from 'node:path';
import type { HelperTranscript } from '@shared/helperAgents';
import { readBackgroundTasks } from './backgroundTasks';
import { HelperTranscriptParser } from './helperTranscriptParser';
import { checkTranscriptPath, encodeProjectDir, projectDirMayHold } from './transcriptPath';

export const FIRST_READ_BYTES = 1024 * 1024;
// At most this many bytes are read in one ask (a file that grew more is caught up over the next
// asks)
export const MAX_READ_BYTES = 2 * 1024 * 1024;
export const MAX_OPEN = 32;
const MAX_META_FILES = 200;
const MAX_PROJECT_DIRS = 600;

export interface HelperSource {
  sessionId: string;
  cwd: string;
  helperId: string;
}

interface Followed {
  path: string;
  parser: HelperTranscriptParser;
  decoder: StringDecoder;
  offset: number;
  startedMidFile: boolean;
  skipPartial: boolean;
  mtimeMs: number;
}

const asRecord = (v: unknown): Record<string, unknown> | undefined =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;

async function readRange(path: string, start: number, length: number): Promise<Buffer> {
  const handle = await open(path, 'r');
  try {
    const buffer = Buffer.alloc(length);
    let read = 0;
    while (read < length) {
      const { bytesRead } = await handle.read(buffer, read, length - read, start + read);
      if (bytesRead === 0) break;
      read += bytesRead;
    }
    return buffer.subarray(0, read);
  } finally {
    await handle.close();
  }
}

async function isDir(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

export class HelperTranscripts {
  private readonly folders = new Map<string, string>();
  private readonly followed = new Map<string, Followed>();

  constructor(
    // `<config>/projects`: the only folder helper files may be in.
    private readonly root: string,
  ) {}

  async read(source: HelperSource, now: number = Date.now()): Promise<HelperTranscript> {
    const key = `${source.sessionId}/${source.helperId}`;
    try {
      let f = this.followed.get(key);
      if (!f) {
        const path = await this.findFile(source);
        if (path === null) return notFound();
        f = {
          path,
          parser: new HelperTranscriptParser(source.cwd),
          decoder: new StringDecoder('utf8'),
          offset: -1,
          startedMidFile: false,
          skipPartial: false,
          mtimeMs: 0,
        };
        this.followed.set(key, f);
        while (this.followed.size > MAX_OPEN) {
          const first = this.followed.keys().next().value;
          if (first === undefined || first === key) break;
          this.followed.delete(first);
        }
      } else {
        // used again: it is the newest
        this.followed.delete(key);
        this.followed.set(key, f);
      }
      const check = await checkTranscriptPath(f.path, this.root);
      if (!check.ok) {
        this.followed.delete(key);
        return notFound();
      }
      const st = await stat(check.realPath);
      if (f.offset < 0 || st.size < f.offset) {
        // first read, or the file shrank (replaced): from its last FIRST_READ_BYTES
        f.parser.reset();
        f.decoder = new StringDecoder('utf8');
        const start = Math.max(0, st.size - FIRST_READ_BYTES);
        f.offset = start;
        f.startedMidFile = start > 0;
        f.skipPartial = start > 0;
      }
      if (st.size > f.offset) {
        const length = Math.min(st.size - f.offset, MAX_READ_BYTES);
        const bytes = await readRange(check.realPath, f.offset, length);
        f.offset += bytes.length;
        let text = f.decoder.write(bytes);
        if (f.skipPartial) {
          const cut = text.indexOf('\n');
          if (cut < 0) text = '';
          else {
            text = text.slice(cut + 1);
            f.skipPartial = false;
          }
        }
        f.parser.push(text);
      }
      f.mtimeMs = st.mtimeMs;
      const background = await readBackgroundTasks(check.realPath, now, 8, true);
      return {
        found: true,
        items: f.parser.snapshot(),
        truncated: f.parser.truncated || f.startedMidFile,
        background: background.map((b) => ({
          id: b.id,
          description: b.description,
          startedAt: b.startedAt,
        })),
        ...(f.parser.model !== undefined ? { model: f.parser.model } : {}),
        updatedAt: Math.round(st.mtimeMs),
      };
    } catch {
      return notFound();
    }
  }

  clear(): void {
    this.folders.clear();
    this.followed.clear();
  }

  private async findFile(source: HelperSource): Promise<string | null> {
    const folder = await this.findFolder(source);
    if (folder === null) return null;
    let names: string[];
    try {
      names = (await readdir(folder)).filter((n) => n.endsWith('.meta.json'));
    } catch {
      return null;
    }
    for (const name of names.slice(0, MAX_META_FILES)) {
      const stem = name.replace(/\.meta\.json$/, '');
      let matches = stem === source.helperId;
      if (!matches) {
        const meta = await readSmallJson(join(folder, name));
        matches = meta?.toolUseId === source.helperId;
      }
      if (matches) return join(folder, `${stem}.jsonl`);
    }
    return null;
  }

  // `<project>/<session>/subagents` for the session
  private async findFolder(source: HelperSource): Promise<string | null> {
    const known = this.folders.get(source.sessionId);
    if (known !== undefined && (await isDir(known))) return known;
    const guess = join(this.root, encodeProjectDir(source.cwd), source.sessionId, 'subagents');
    if (await isDir(guess)) {
      this.folders.set(source.sessionId, guess);
      return guess;
    }
    let dirs: string[];
    try {
      dirs = (await readdir(this.root, { withFileTypes: true }))
        .filter((d) => d.isDirectory())
        .map((d) => d.name);
    } catch {
      return null;
    }
    // the likely ones first (the folder or a shortened form of it), then the rest
    const likely = dirs.filter((d) => projectDirMayHold(d, source.cwd));
    const rest = dirs.filter((d) => !likely.includes(d));
    for (const dir of [...likely, ...rest].slice(0, MAX_PROJECT_DIRS)) {
      const candidate = join(this.root, dir, source.sessionId, 'subagents');
      if (await isDir(candidate)) {
        this.folders.set(source.sessionId, candidate);
        return candidate;
      }
    }
    return null;
  }
}

async function readSmallJson(path: string): Promise<Record<string, unknown> | undefined> {
  try {
    const size = (await stat(path)).size;
    if (size === 0 || size > 16 * 1024) return undefined;
    return asRecord(JSON.parse((await readRange(path, 0, size)).toString('utf8')));
  } catch {
    return undefined;
  }
}

function notFound(): HelperTranscript {
  return { found: false, items: [], truncated: false, background: [], updatedAt: null };
}
