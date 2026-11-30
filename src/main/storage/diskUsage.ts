// Disk helpers for Settings > Storage and the cleanups

import { lstat, readdir, rm } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import type { StoragePartId } from '@shared/storage';
import { pathKey } from '../handoffs/fileTracker';

export function isStrictlyInside(root: string, target: string): boolean {
  const base = pathKey(resolve(root)).replace(/\/+$/, '');
  const key = pathKey(resolve(target));
  return key.length > base.length && key.startsWith(base + '/');
}

// Do the two paths overlap (equal, or one inside the other)?
export function pathsOverlap(a: string, b: string): boolean {
  const ka = pathKey(resolve(a)).replace(/\/+$/, '');
  const kb = pathKey(resolve(b)).replace(/\/+$/, '');
  return ka === kb || ka.startsWith(kb + '/') || kb.startsWith(ka + '/');
}

const BATCH = 32;

export async function dirSizeBytes(path: string): Promise<number> {
  let total = 0;
  const stack: string[] = [path];
  while (stack.length > 0) {
    const batch = stack.splice(-BATCH);
    const results = await Promise.all(
      batch.map(async (entry) => {
        try {
          const info = await lstat(entry);
          if (info.isSymbolicLink()) return { size: 0, children: [] as string[] };
          if (!info.isDirectory()) return { size: info.size, children: [] as string[] };
          const names = await readdir(entry);
          return { size: 0, children: names.map((n) => join(entry, n)) };
        } catch {
          return { size: 0, children: [] as string[] };
        }
      }),
    );
    for (const r of results) {
      total += r.size;
      stack.push(...r.children);
    }
    await new Promise<void>((done) => setImmediate(done));
  }
  return total;
}

export async function hasNoFiles(path: string): Promise<boolean> {
  const stack = [path];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    let names: string[];
    try {
      const info = await lstat(dir);
      if (!info.isDirectory()) return false; // a file or a link
      names = await readdir(dir);
    } catch {
      continue;
    }
    for (const name of names) stack.push(join(dir, name));
  }
  return true;
}

const CACHE_FOLDERS = new Set(
  [
    'Cache',
    'Code Cache',
    'GPUCache',
    'DawnCache',
    'DawnGraphiteCache',
    'DawnWebGPUCache',
    'GrShaderCache',
    'ShaderCache',
    'component_crx_cache',
    'Service Worker',
    'blob_storage',
    'Shared Dictionary',
    'scratch',
  ].map((n) => n.toLowerCase()),
);

const LOG_FOLDERS = new Set(
  ['logs', 'crashpad', 'crashes', 'crash dumps'].map((n) => n.toLowerCase()),
);

export function classifyUserDataEntry(name: string): Exclude<StoragePartId, 'worktrees'> {
  const lower = name.toLowerCase();
  if (lower === 'snapshots') return 'snapshots';
  if (lower === 'workspaces') return 'workspaces';
  if (lower.startsWith('crew.db')) return 'database';
  if (LOG_FOLDERS.has(lower)) return 'logs';
  if (CACHE_FOLDERS.has(lower)) return 'caches';
  return 'other';
}

export async function measureUserData(
  userData: string,
): Promise<Record<Exclude<StoragePartId, 'worktrees'>, number>> {
  const sums = { snapshots: 0, database: 0, logs: 0, caches: 0, workspaces: 0, other: 0 };
  let names: string[];
  try {
    names = await readdir(userData);
  } catch {
    return sums;
  }
  for (let i = 0; i < names.length; i += 8) {
    const slice = names.slice(i, i + 8);
    const sizes = await Promise.all(slice.map((n) => dirSizeBytes(join(userData, n))));
    slice.forEach((name, j) => {
      sums[classifyUserDataEntry(name)] += sizes[j] ?? 0;
    });
  }
  return sums;
}

export const SHADOW_NAME = /^[0-9a-f]{40}\.git$/;

export async function removeChildFolder(root: string, name: string): Promise<boolean> {
  if (name === '' || name === '.' || name === '..' || /[\\/]/.test(name)) return false;
  const target = join(resolve(root), name);
  if (!isStrictlyInside(root, target) || dirname(target) !== resolve(root)) return false;
  if (basename(target) !== name) return false;
  try {
    const info = await lstat(target);
    if (!info.isDirectory() || info.isSymbolicLink()) return false;
    await rm(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    return true;
  } catch {
    return false;
  }
}
