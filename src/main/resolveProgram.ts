// finds a program Crew starts in a project folder (`git`, `gh`, a Check's command) as a full path

import { lstatSync, statSync } from 'node:fs';
import { win32 } from 'node:path';

export interface ResolveDeps {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  isFile?: (path: string) => boolean;
}

const isFileOnDisk = (path: string): boolean => {
  try {
    return statSync(path).isFile();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EACCES') return false;
    try {
      return lstatSync(path).isSymbolicLink();
    } catch {
      return false;
    }
  }
};

// The PATH entries that are a full path with a drive letter (quotes and trailing slashes removed).
export function absolutePathEntries(pathValue: string): string[] {
  const out: string[] = [];
  for (const raw of pathValue.split(';')) {
    const entry = raw.trim().replace(/^"(.*)"$/, '$1');
    if (/^[A-Za-z]:[\\/]/.test(entry)) out.push(entry);
  }
  return out;
}

const found = new Map<string, string>();

export function resolveShim(word: string, cwd: string, deps: ResolveDeps = {}): string | null {
  const env = deps.env ?? process.env;
  const isFile = deps.isFile ?? isFileOnDisk;
  const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path');
  const named = /\.(cmd|bat)$/i.test(word);
  const files = named ? [word] : ['.exe', '.bat', '.cmd'].map((ending) => word + ending);
  const folders = absolutePathEntries(pathKey ? (env[pathKey] ?? '') : '');
  for (const dir of named ? [...folders, cwd] : folders) {
    for (const file of files) {
      const candidate = win32.join(dir, file);
      if (isFile(candidate)) return candidate;
    }
  }
  return null;
}

export function resolveProgram(name: string, deps: ResolveDeps = {}): string | null {
  const platform = deps.platform ?? process.platform;
  if (platform !== 'win32' || /[\\/]/.test(name)) return name;
  const file = /\.(exe|com)$/i.test(name) ? name : `${name}.exe`;
  const env = deps.env ?? process.env;
  const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path');
  const pathValue = pathKey ? (env[pathKey] ?? '') : '';
  const key = `${name}\0${pathValue}`;
  const isFile = deps.isFile ?? isFileOnDisk;
  const known = deps.isFile === undefined ? found.get(key) : undefined;
  if (known !== undefined) return known;
  for (const dir of absolutePathEntries(pathValue)) {
    const candidate = win32.join(dir, file);
    if (isFile(candidate)) {
      if (deps.isFile === undefined) found.set(key, candidate);
      return candidate;
    }
  }
  return null;
}
