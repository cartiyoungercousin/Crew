// Disk use and the safe cleanups, with temp folders and real git

import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorktreeInfo } from '@shared/git';
import { isStorageFolderKey } from '@shared/storage';
import {
  SHADOW_NAME,
  classifyUserDataEntry,
  dirSizeBytes,
  isStrictlyInside,
  measureUserData,
  pathsOverlap,
  removeChildFolder,
} from './diskUsage';
import { StorageService, type StorageAgentView } from './StorageService';

vi.setConfig({ testTimeout: 30_000 });

let base: string;
let userData: string;
let shadowRoot: string;
let workspaceRoot: string;
let agents: StorageAgentView[];
let rooms: string[];
let worktrees: WorktreeInfo[];

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim();

const put = (path: string, text = 'x') => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
const shadowName = (n: number) => `${String(n).repeat(40).slice(0, 40)}.git`;
const makeShadow = (name: string, bytes = 1000) =>
  put(join(shadowRoot, name, 'objects', 'blob'), 'z'.repeat(bytes));

function service(extra: Partial<ConstructorParameters<typeof StorageService>[0]> = {}) {
  return new StorageService({
    userData,
    shadowRoot,
    workspaceRoot,
    agents: () => agents,
    roomFolders: () => rooms,
    shadowHash: (path) =>
      path
        .replace(/[^a-z0-9]/gi, '')
        .toLowerCase()
        .padEnd(40, '0')
        .slice(0, 40),
    worktreesOf: () => Promise.resolve(worktrees),
    shadowGraceMs: 0,
    // a folder made a moment ago can read a few milliseconds "in the future" on Windows
    now: () => Date.now() + 5000,
    ...extra,
  });
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'crew storage '));
  userData = join(base, 'userData');
  shadowRoot = join(userData, 'snapshots');
  workspaceRoot = join(userData, 'workspaces');
  mkdirSync(shadowRoot, { recursive: true });
  mkdirSync(workspaceRoot, { recursive: true });
  agents = [];
  rooms = [];
  worktrees = [];
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

describe('path containment', () => {
  it('only accepts paths strictly inside the root', () => {
    expect(isStrictlyInside('C:\\a\\root', 'C:\\a\\root\\child')).toBe(true);
    expect(isStrictlyInside('C:\\a\\root', 'C:\\A\\ROOT\\child\\deep')).toBe(true);
    expect(isStrictlyInside('C:\\a\\root', 'C:\\a\\root')).toBe(false);
    expect(isStrictlyInside('C:\\a\\root', 'C:\\a\\root2\\child')).toBe(false);
    expect(isStrictlyInside('C:\\a\\root', 'C:\\a\\root\\..\\other')).toBe(false);
    expect(pathsOverlap('C:\\a\\x', 'C:\\a\\x\\y')).toBe(true);
    expect(pathsOverlap('C:\\a\\x', 'C:\\a\\xy')).toBe(false);
  });

  it('removeChildFolder refuses anything but a plain folder directly inside the root', async () => {
    put(join(base, 'outside', 'keep.txt'));
    put(join(shadowRoot, 'inner', 'f.txt'));
    for (const name of [
      '',
      '.',
      '..',
      '../outside',
      '..\\outside',
      'inner/f.txt',
      join(base, 'outside'),
    ]) {
      expect(await removeChildFolder(shadowRoot, name), name).toBe(false);
    }
    expect(existsSync(join(base, 'outside', 'keep.txt'))).toBe(true);
    expect(existsSync(join(shadowRoot, 'inner', 'f.txt'))).toBe(true);
    expect(await removeChildFolder(shadowRoot, 'inner')).toBe(true);
    expect(existsSync(join(shadowRoot, 'inner'))).toBe(false);
  });

  it('removeChildFolder never follows a link out of the root', async () => {
    put(join(base, 'outside', 'precious.txt'));
    try {
      symlinkSync(join(base, 'outside'), join(shadowRoot, 'link'), 'junction');
    } catch {
      return;
    }
    expect(await removeChildFolder(shadowRoot, 'link')).toBe(false);
    expect(existsSync(join(base, 'outside', 'precious.txt'))).toBe(true);
  });

  it('only shadow-looking names are ever removed from the snapshots folder', async () => {
    put(join(shadowRoot, 'notes', 'a.txt'));
    makeShadow(shadowName(1));
    const names = await service().orphanShadowNames();
    expect(names).toEqual([shadowName(1)]);
    expect(SHADOW_NAME.test('notes')).toBe(false);
  });
});

describe('size breakdown', () => {
  it('sums every top-level entry into the parts and counts a link as zero', async () => {
    put(join(userData, 'crew.db'), 'd'.repeat(500));
    put(join(userData, 'crew.db-wal'), 'd'.repeat(100));
    put(join(userData, 'logs', 'crew-1.log'), 'l'.repeat(300));
    put(join(userData, 'Cache', 'c1'), 'c'.repeat(200));
    put(join(userData, 'GPUCache', 'c2'), 'c'.repeat(50));
    put(join(userData, 'whisper', 'model.bin'), 'w'.repeat(700));
    put(join(workspaceRoot, 'a-1', 'f.txt'), 'f'.repeat(40));
    makeShadow(shadowName(1), 2000);
    expect(classifyUserDataEntry('crew.db-shm')).toBe('database');
    expect(classifyUserDataEntry('Code Cache')).toBe('caches');
    expect(classifyUserDataEntry('whisper')).toBe('other');

    const sums = await measureUserData(userData);
    expect(sums).toEqual({
      snapshots: 2000,
      database: 600,
      logs: 300,
      caches: 250,
      workspaces: 40,
      other: 700,
    });

    const usage = await service().usage();
    expect(usage.userData).toBe(userData);
    expect(usage.totalBytes).toBe(2000 + 600 + 300 + 250 + 40 + 700);
    expect(usage.parts.map((p) => p.id)).toEqual([
      'snapshots',
      'database',
      'logs',
      'caches',
      'workspaces',
      'worktrees',
      'other',
    ]);
  });

  it('does not follow links when sizing and tolerates a missing folder', async () => {
    put(join(base, 'outside', 'big.bin'), 'b'.repeat(5000));
    put(join(userData, 'x', 'small'), 's'.repeat(10));
    try {
      symlinkSync(join(base, 'outside'), join(userData, 'x', 'link'), 'junction');
    } catch {
      // links not allowed: the size is still the small file
    }
    expect(await dirSizeBytes(join(userData, 'x'))).toBe(10);
    expect(await dirSizeBytes(join(base, 'nope'))).toBe(0);
  });
});

describe('orphan undo snapshots', () => {
  it('finds repositories no agent maps to, and leaves live and fresh ones alone', async () => {
    agents = [{ id: 'a', workspacePath: 'C:\\Work\\Live' }];
    const hash = (p: string) =>
      p
        .replace(/[^a-z0-9]/gi, '')
        .toLowerCase()
        .padEnd(40, '0')
        .slice(0, 40);
    makeShadow(`${hash('C:\\Work\\Live')}.git`);
    makeShadow(shadowName(2));
    makeShadow(shadowName(3));
    // the third is brand new: a grace period protects it
    const old = new Date(Date.now() - 3600_000);
    utimesSync(join(shadowRoot, shadowName(2)), old, old);
    const svc = service({ shadowGraceMs: 600_000 });
    expect(await svc.orphanShadowNames()).toEqual([shadowName(2)]);
    expect(await svc.removeOrphanShadows()).toBe(1);
    expect(existsSync(join(shadowRoot, shadowName(2)))).toBe(false);
    expect(existsSync(join(shadowRoot, shadowName(3)))).toBe(true);
    expect(existsSync(join(shadowRoot, `${hash('C:\\Work\\Live')}.git`))).toBe(true);
  });

  it('does not remove a repository whose folder got an agent after the list was made', async () => {
    makeShadow(shadowName(5));
    let calls = 0;
    const svc = service({
      // the first look (the list of orphans) sees no agent
      agents: () => (++calls === 1 ? [] : [{ id: 'new', workspacePath: '5'.repeat(40) }]),
    });
    expect(await svc.removeOrphanShadows()).toBe(0);
    expect(existsSync(join(shadowRoot, shadowName(5)))).toBe(true);
  });

  it('does not remove a repository that became busy after the list was made', async () => {
    makeShadow(shadowName(6));
    let asked = 0;
    const svc = service({ isShadowBusy: () => ++asked > 1 });
    expect(await svc.removeOrphanShadows()).toBe(0);
    expect(existsSync(join(shadowRoot, shadowName(6)))).toBe(true);
  });

  it('skips a repository that is in use right now', async () => {
    makeShadow(shadowName(4));
    const svc = service({ isShadowBusy: (dir) => dir.endsWith(shadowName(4)) });
    expect(await svc.orphanShadowNames()).toEqual([]);
  });
});

describe('orphan agent workspaces', () => {
  it('lists folders nothing points at; removes only empty ones or clean pushed repos', async () => {
    agents = [{ id: 'a', workspacePath: join(workspaceRoot, 'used-1') }];
    put(join(workspaceRoot, 'used-1', 'work.txt'), 'in use');
    mkdirSync(join(workspaceRoot, 'empty-2', 'sub'), { recursive: true });
    put(join(workspaceRoot, 'files-3', 'notes.txt'), 'my notes');
    const dirty = join(workspaceRoot, 'dirty-4');
    mkdirSync(dirty, { recursive: true });
    git(dirty, 'init', '--quiet');
    put(join(dirty, 'new.txt'), 'uncommitted');
    const committed = join(workspaceRoot, 'committed-5');
    mkdirSync(committed, { recursive: true });
    git(committed, 'init', '--quiet');
    put(join(committed, 'a.txt'), 'a');
    git(committed, 'add', '-A');
    git(committed, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'one');

    const svc = service();
    const found = await svc.findOrphanWorkspaces();
    const byName = Object.fromEntries(found.map((w) => [w.name, w]));
    expect(Object.keys(byName).sort()).toEqual(['committed-5', 'dirty-4', 'empty-2', 'files-3']);
    expect(byName['empty-2']!.removable).toBe(true);
    expect(byName['files-3']!.removable).toBe(false);
    expect(byName['dirty-4']!.removable).toBe(false);
    expect(byName['dirty-4']!.reason).toMatch(/not committed/);
    expect(byName['committed-5']!.removable).toBe(false); // commits that exist only here

    const report = await svc.cleanUp();
    expect(report.workspacesRemoved).toBe(1);
    expect(report.workspacesKept.sort()).toEqual(['committed-5', 'dirty-4', 'files-3']);
    expect(existsSync(join(workspaceRoot, 'empty-2'))).toBe(false);
    expect(existsSync(join(workspaceRoot, 'used-1', 'work.txt'))).toBe(true);
    expect(existsSync(join(workspaceRoot, 'files-3', 'notes.txt'))).toBe(true);
    expect(existsSync(join(dirty, 'new.txt'))).toBe(true);
    expect(existsSync(join(committed, 'a.txt'))).toBe(true);
  });

  it('a folder an agent or a room points at (or contains) is never an orphan', async () => {
    mkdirSync(join(workspaceRoot, 'room-1'), { recursive: true });
    mkdirSync(join(workspaceRoot, 'parent-2', 'inner'), { recursive: true });
    rooms = [join(workspaceRoot, 'room-1')];
    agents = [{ id: 'a', workspacePath: join(workspaceRoot, 'parent-2', 'inner') }];
    expect(await service().findOrphanWorkspaces()).toEqual([]);
  });
});

describe('worktrees of removed agents', () => {
  const wt = (path: string, extra: Partial<WorktreeInfo> = {}): WorktreeInfo => ({
    path,
    branch: 'crew/x',
    head: 'abc',
    isMain: false,
    detached: false,
    locked: false,
    prunable: false,
    crewManaged: true,
    ...extra,
  });

  it('lists crew worktrees no agent works in, with sizes, and never deletes them', async () => {
    const repo = join(base, 'repo');
    const mine = join(base, 'repo.crew', 'scout');
    const gone = join(base, 'repo.crew', 'old-agent');
    put(join(gone, 'big.bin'), 'g'.repeat(1234));
    put(join(mine, 'f.txt'));
    agents = [{ id: 'a', workspacePath: mine, worktreeOf: repo }];
    worktrees = [
      wt(repo, { isMain: true, crewManaged: false, branch: 'main' }),
      wt(mine, { branch: 'crew/scout' }),
      wt(gone, { branch: 'crew/old-agent' }),
      wt(join(base, 'elsewhere'), { crewManaged: false }),
    ];
    const svc = service();
    const found = await svc.findOrphanWorktrees();
    expect(found).toEqual([
      { path: gone, repo, branch: 'crew/old-agent', bytes: 1234, locked: false },
    ]);
    const usage = await svc.usage();
    expect(usage.parts.find((p) => p.id === 'worktrees')!.bytes).toBe(1234);
    await svc.cleanUp();
    expect(existsSync(join(gone, 'big.bin'))).toBe(true); // cleanup never removes a worktree
  });
});

describe('Clean up now', () => {
  it('compacts live shadows, removes orphan ones and reports what it freed', async () => {
    const live = 'C:\\Work\\Live';
    agents = [{ id: 'a', workspacePath: live }];
    const hash = live
      .replace(/[^a-z0-9]/gi, '')
      .toLowerCase()
      .padEnd(40, '0')
      .slice(0, 40);
    makeShadow(`${hash}.git`, 100);
    makeShadow(shadowName(5), 50_000);
    const collect = vi.fn().mockResolvedValue('done');
    const svc = service({ collectShadow: collect });
    const report = await svc.cleanUp();
    expect(collect).toHaveBeenCalledWith(live, { force: true });
    expect(report.shadowsCompacted).toBe(1);
    expect(report.orphanShadowsRemoved).toBe(1);
    expect(report.freedBytes).toBe(50_000);
    expect(existsSync(join(shadowRoot, `${hash}.git`))).toBe(true);
  });

  it('counts a busy shadow as skipped and runs one cleanup at a time', async () => {
    agents = [{ id: 'a', workspacePath: 'C:\\Work\\Live' }];
    const collect = vi.fn().mockResolvedValue('skipped-busy');
    const svc = service({ collectShadow: collect });
    const [one, two] = await Promise.all([svc.cleanUp(), svc.cleanUp()]);
    expect(one).toBe(two);
    expect(one.shadowsSkippedBusy).toBe(1);
    expect(collect).toHaveBeenCalledTimes(1);
  });
});

describe('IPC validation', () => {
  it('accepts exactly the three folder keys', () => {
    for (const key of ['userData', 'snapshots', 'workspaces'])
      expect(isStorageFolderKey(key)).toBe(true);
    for (const bad of [
      '',
      'logs',
      '..',
      'C:\\Windows',
      '~/.claude',
      'userData/..',
      null,
      undefined,
      3,
      {},
    ]) {
      expect(isStorageFolderKey(bad), String(bad)).toBe(false);
    }
  });
});
