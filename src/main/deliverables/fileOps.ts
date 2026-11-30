// The disk, as the deliverables code sees it

import {
  closeSync,
  mkdirSync,
  openSync,
  readSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';

export interface FileInfo {
  isFile: boolean;
  size: number;
  mtimeMs: number;
  birthtimeMs: number;
}

export interface FileOps {
  stat(path: string): FileInfo | null;
  realpath(path: string): string | null;
  readHead(path: string, bytes: number): string | null;
  readText(path: string, max: number): { text: string; truncated: boolean } | null;
  /** Crew's own snapshot files only: written under its data folder */
  writeSnapshot(path: string, text: string): void;
  removeSnapshot(path: string): void;
}

const decode = (buffer: Buffer): string => buffer.toString('utf8').replace(/^\uFEFF/, '');

export const realFileOps: FileOps = {
  stat(path) {
    try {
      const s = statSync(path);
      return { isFile: s.isFile(), size: s.size, mtimeMs: s.mtimeMs, birthtimeMs: s.birthtimeMs };
    } catch {
      return null;
    }
  },
  realpath(path) {
    try {
      return realpathSync.native(path);
    } catch {
      return null;
    }
  },
  readHead(path, bytes) {
    let fd: number | null = null;
    try {
      fd = openSync(path, 'r');
      const buffer = Buffer.alloc(bytes);
      const read = readSync(fd, buffer, 0, bytes, 0);
      return decode(buffer.subarray(0, read));
    } catch {
      return null;
    } finally {
      if (fd !== null) {
        try {
          closeSync(fd);
        } catch {
          // already closed
        }
      }
    }
  },
  readText(path, max) {
    let fd: number | null = null;
    try {
      fd = openSync(path, 'r');
      const size = statSync(path).size;
      const length = Math.min(size, max);
      const buffer = Buffer.alloc(length);
      const read = readSync(fd, buffer, 0, length, 0);
      return { text: decode(buffer.subarray(0, read)), truncated: size > max };
    } catch {
      return null;
    } finally {
      if (fd !== null) {
        try {
          closeSync(fd);
        } catch {
          // already closed
        }
      }
    }
  },
  writeSnapshot(path, text) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text, 'utf8');
  },
  removeSnapshot(path) {
    try {
      rmSync(path, { force: true });
    } catch {
      // a snapshot that cannot be removed is only wasted space
    }
  },
};
