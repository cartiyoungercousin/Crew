import {
  constants,
  copyFileSync,
  lstatSync,
  mkdirSync,
  watch as fsWatch,
  type FSWatcher,
} from 'node:fs';
import { basename, extname, join } from 'node:path';
import { logError } from '../log';

export interface FileInfo {
  isFile: boolean;
  isSymlink: boolean;
  size: number;
}

export interface FileOps {
  stat(path: string): FileInfo | null;
  copyUnique(source: string, destDir: string): string;
}

export interface FolderWatcher {
  close(): void;
}

/** Watch `dir` and all its subfolders. `onChange` gets the changed path relative to `dir`. */
export type WatchFn = (
  dir: string,
  onChange: (relativePath: string) => void,
) => FolderWatcher | null;

export const realFileOps: FileOps = {
  stat(path) {
    try {
      const s = lstatSync(path);
      return { isFile: s.isFile(), isSymlink: s.isSymbolicLink(), size: s.size };
    } catch {
      return null;
    }
  },

  copyUnique(source, destDir) {
    mkdirSync(destDir, { recursive: true });
    // eslint-disable-next-line no-control-regex
    const clean = basename(source).replace(/[\u0000-\u001f<>:"|?*]/g, '_') || 'file';
    const ext = extname(clean);
    const stem = ext ? clean.slice(0, -ext.length) : clean;
    for (let n = 1; n <= 1000; n++) {
      const name = n === 1 ? clean : `${stem} (${n})${ext}`;
      const dest = join(destDir, name);
      try {
        copyFileSync(source, dest, constants.COPYFILE_EXCL); // fails if it exists: never overwrites
        return dest;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    }
    throw new Error('Too many files with that name in the handoffs folder.');
  },
};

export const realWatch: WatchFn = (dir, onChange) => {
  let watcher: FSWatcher;
  try {
    watcher = fsWatch(dir, { recursive: true, persistent: false }, (_event, filename) => {
      if (filename) onChange(filename.toString());
    });
  } catch (error) {
    logError(`could not watch ${dir}:`, error);
    return null;
  }
  watcher.on('error', (error) => {
    logError(`watcher for ${dir} failed:`, error);
    try {
      watcher.close();
    } catch {
      // already closed
    }
  });
  return { close: () => watcher.close() };
};
