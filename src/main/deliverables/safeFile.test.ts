// May a file be read for the user?

import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { realFileOps } from './fileOps';
import { resolveServable, type SafeContext } from './safeFile';
import { MemFs } from './deliverablesTestKit';

function memContext(fs: MemFs, roots: string[] = ['/work/app']): SafeContext {
  return { roots, repliesDir: '/data/deliverables/replies', fs, caseInsensitive: false };
}
const file = (path: string, name = path.slice(path.lastIndexOf('/') + 1)) => ({
  source: 'file' as const,
  path,
  name,
});

describe('resolveServable (in memory)', () => {
  const fs = new MemFs()
    .add('/work/app/reports/q3.md', { text: '# Q3' })
    .add('/work/app/chart.png', { size: 4000 })
    .add('/work/app/.ssh/key.png')
    .add('/work/app/node_modules/pkg/logo.png')
    .add('/work/app/run.sh')
    .add('/outside/secret.png')
    .add('/work/app-other/a.png')
    .addDir('/work/app/reports/folder.png')
    .add('/data/deliverables/replies/abc.md', { text: 'reply' });

  it('serves a file inside a known project folder', () => {
    const r = resolveServable(file('/work/app/reports/q3.md'), memContext(fs));
    expect(r).toMatchObject({
      ok: true,
      file: '/work/app/reports/q3.md',
      type: { viewer: 'markdown' },
    });
    expect(resolveServable(file('/work/app/chart.png'), memContext(fs))).toMatchObject({
      ok: true,
      size: 4000,
    });
  });

  it('refuses a file outside every known folder, a look-alike folder, and a traversal', () => {
    expect(resolveServable(file('/outside/secret.png'), memContext(fs))).toEqual({
      ok: false,
      code: 'blocked',
    });
    expect(resolveServable(file('/work/app-other/a.png'), memContext(fs))).toEqual({
      ok: false,
      code: 'blocked',
    });
    expect(resolveServable(file('/work/app/../outside/secret.png'), memContext(fs))).toEqual({
      ok: false,
      code: 'blocked',
    });
    expect(
      resolveServable(file('/work/app/reports/../../../outside/secret.png'), memContext(fs)),
    ).toEqual({ ok: false, code: 'blocked' });
  });

  it('refuses a file under a folder of keys, logins or plumbing', () => {
    expect(resolveServable(file('/work/app/.ssh/key.png'), memContext(fs))).toEqual({
      ok: false,
      code: 'blocked',
    });
    expect(resolveServable(file('/work/app/node_modules/pkg/logo.png'), memContext(fs))).toEqual({
      ok: false,
      code: 'blocked',
    });
  });

  it('refuses a type nobody views, and a folder that is named like a picture', () => {
    expect(resolveServable(file('/work/app/run.sh'), memContext(fs))).toEqual({
      ok: false,
      code: 'blocked',
    });
    expect(resolveServable(file('/work/app/reports/folder.png'), memContext(fs))).toEqual({
      ok: false,
      code: 'missing',
    });
  });

  it('says "missing" for a file that is gone, and has no roots to serve from when none are known', () => {
    expect(resolveServable(file('/work/app/gone.png'), memContext(fs))).toEqual({
      ok: false,
      code: 'missing',
    });
    expect(resolveServable(file('/work/app/chart.png'), memContext(fs, []))).toEqual({
      ok: false,
      code: 'blocked',
    });
  });

  it('refuses a link that leads out of the project, even when its own path is inside', () => {
    const linked = new MemFs()
      .add('/outside/secret.png')
      .link('/work/app/shortcut.png', '/outside/secret.png')
      .link('/work/app/out', '/outside')
      .add('/work/app/real.png');
    expect(resolveServable(file('/work/app/shortcut.png'), memContext(linked))).toEqual({
      ok: false,
      code: 'blocked',
    });
    expect(resolveServable(file('/work/app/out/secret.png'), memContext(linked))).toEqual({
      ok: false,
      code: 'blocked',
    });
    expect(resolveServable(file('/work/app/real.png'), memContext(linked))).toMatchObject({
      ok: true,
    });
  });

  it('refuses a link whose name is a picture but whose target is not a viewable type', () => {
    const linked = new MemFs()
      .add('/work/app/run.sh')
      .link('/work/app/pic.png', '/work/app/run.sh');
    expect(resolveServable(file('/work/app/pic.png'), memContext(linked))).toEqual({
      ok: false,
      code: 'blocked',
    });
  });

  it('accepts a link that stays inside the project', () => {
    const linked = new MemFs()
      .add('/work/app/reports/q3.md')
      .link('/work/app/latest.md', '/work/app/reports/q3.md');
    expect(resolveServable(file('/work/app/latest.md'), memContext(linked))).toMatchObject({
      ok: true,
      file: '/work/app/reports/q3.md',
    });
  });

  it('reads a saved reply only from the replies folder', () => {
    const reply = {
      source: 'reply' as const,
      name: 'abc.md',
      path: '/data/deliverables/replies/abc.md',
    };
    expect(resolveServable(reply, memContext(fs))).toMatchObject({ ok: true });
    expect(resolveServable({ ...reply, path: '/work/app/reports/q3.md' }, memContext(fs))).toEqual({
      ok: false,
      code: 'blocked',
    });
    expect(resolveServable(file('/data/deliverables/replies/abc.md'), memContext(fs))).toEqual({
      ok: false,
      code: 'blocked',
    });
  });

  it('compares names without case when the platform does', () => {
    const win = new MemFs().add('/work/App/Chart.png').addDir('/WORK/app');
    const ctx = { ...memContext(win, ['/WORK/app']), caseInsensitive: true };
    expect(resolveServable(file('/work/App/Chart.png'), ctx)).toMatchObject({ ok: true });
  });
});

describe('resolveServable (a real disk)', () => {
  const made: string[] = [];
  afterEach(() => {
    for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('serves a real file in the project and refuses a real link that leaves it', () => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'crew-deliv-')));
    made.push(base);
    const project = join(base, 'project');
    const outside = join(base, 'outside');
    mkdirSync(join(project, 'reports'), { recursive: true });
    mkdirSync(outside);
    writeFileSync(join(project, 'reports', 'q3.md'), '# Q3\n');
    writeFileSync(join(outside, 'secret.png'), 'not really a picture');
    const ctx: SafeContext = {
      roots: [project],
      repliesDir: join(base, 'replies'),
      fs: realFileOps,
      caseInsensitive: process.platform === 'win32' || process.platform === 'darwin',
    };
    expect(resolveServable(file(join(project, 'reports', 'q3.md')), ctx)).toMatchObject({
      ok: true,
    });

    let linked = false;
    try {
      // a junction needs no privilege on Windows; elsewhere it is an ordinary symlink
      symlinkSync(
        outside,
        join(project, 'escape'),
        process.platform === 'win32' ? 'junction' : 'dir',
      );
      linked = true;
    } catch {
      // links cannot be made here: the in-memory test above covers the rule
    }
    if (linked) {
      expect(resolveServable(file(join(project, 'escape', 'secret.png')), ctx)).toEqual({
        ok: false,
        code: 'blocked',
      });
    }
    try {
      symlinkSync(join(outside, 'secret.png'), join(project, 'secret-link.png'), 'file');
      expect(resolveServable(file(join(project, 'secret-link.png')), ctx)).toEqual({
        ok: false,
        code: 'blocked',
      });
    } catch {
      // file links need a privilege on Windows: skipped there
    }
  });
});
