// A disk in memory for the deliverables tests

import type { FileInfo, FileOps } from './fileOps';

interface Entry {
  size: number;
  text: string;
  mtimeMs: number;
  birthtimeMs: number;
  linkTo?: string;
  dir?: boolean;
}

const norm = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '');

export class MemFs implements FileOps {
  readonly entries = new Map<string, Entry>();
  readonly snapshots = new Map<string, string>();

  add(
    path: string,
    options: { size?: number; text?: string; mtimeMs?: number; birthtimeMs?: number } = {},
  ): this {
    const text = options.text ?? '';
    this.entries.set(norm(path), {
      size: options.size ?? Math.max(text.length, 1),
      text,
      mtimeMs: options.mtimeMs ?? 1000,
      birthtimeMs: options.birthtimeMs ?? 1000,
    });
    return this;
  }

  addDir(path: string): this {
    this.entries.set(norm(path), { size: 0, text: '', mtimeMs: 1, birthtimeMs: 1, dir: true });
    return this;
  }

  link(path: string, target: string): this {
    this.entries.set(norm(path), {
      size: 0,
      text: '',
      mtimeMs: 1,
      birthtimeMs: 1,
      linkTo: norm(target),
    });
    return this;
  }

  remove(path: string): this {
    this.entries.delete(norm(path));
    return this;
  }

  // follow links, also through a linked FOLDER on the way ("/work/app/out" -> "/elsewhere").
  private resolve(path: string): string | null {
    let p = norm(path);
    for (let hops = 0; hops < 8; hops++) {
      const own = this.entries.get(p);
      if (own?.linkTo) {
        p = own.linkTo;
        continue;
      }
      // a parent that is a link
      const parts = p.split('/');
      let moved = false;
      for (let i = parts.length - 1; i > 0; i--) {
        const parent = parts.slice(0, i).join('/');
        const e = this.entries.get(parent);
        if (e?.linkTo) {
          p = [e.linkTo, ...parts.slice(i)].join('/');
          moved = true;
          break;
        }
      }
      if (!moved) return this.entries.has(p) || this.isDirPath(p) ? p : null;
    }
    return null;
  }

  private isDirPath(p: string): boolean {
    const prefix = `${p}/`;
    for (const key of this.entries.keys()) if (key.startsWith(prefix)) return true;
    return this.entries.get(p)?.dir === true;
  }

  stat(path: string): FileInfo | null {
    const real = this.resolve(path);
    if (real === null) return null;
    const e = this.entries.get(real);
    if (!e)
      return this.isDirPath(real) ? { isFile: false, size: 0, mtimeMs: 1, birthtimeMs: 1 } : null;
    return { isFile: !e.dir, size: e.size, mtimeMs: e.mtimeMs, birthtimeMs: e.birthtimeMs };
  }

  realpath(path: string): string | null {
    return this.resolve(path);
  }

  readHead(path: string, bytes: number): string | null {
    const real = this.resolve(path);
    const e = real === null ? undefined : this.entries.get(real);
    return e && !e.dir ? e.text.slice(0, bytes) : null;
  }

  readText(path: string, max: number): { text: string; truncated: boolean } | null {
    const real = this.resolve(path);
    const e = real === null ? undefined : this.entries.get(real);
    if (!e || e.dir) return null;
    return { text: e.text.slice(0, max), truncated: e.text.length > max };
  }

  writeSnapshot(path: string, text: string): void {
    this.snapshots.set(norm(path), text);
    this.add(path, { text, size: text.length });
  }

  removeSnapshot(path: string): void {
    this.snapshots.delete(norm(path));
    this.entries.delete(norm(path));
  }
}
