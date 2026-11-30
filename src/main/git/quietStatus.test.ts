// A project's own git config can name a program as a filter, and `git status` runs it

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { realCommandRunner } from '../github/ghRunner';
import { runGit } from './git';
import { isClean, quietStatus } from './quietStatus';

let root = '';
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'crew-quiet-status-'));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    'git',
    [
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@example.invalid',
      '-c',
      'core.autocrlf=false',
      '-c',
      'protocol.file.allow=always',
      ...args,
    ],
    { cwd, stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' },
  );

function repo(name: string): string {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  writeFileSync(join(dir, 'a.txt'), 'hello\n');
  writeFileSync(join(dir, '.gitattributes'), '*.txt filter=x=y\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'one');
  return dir;
}
/** The file's date moves on, so git has to read it (through the filter) to tell whether it changed */
const touch = (file: string) => utimesSync(file, new Date(2001, 0, 1), new Date(2001, 0, 1));
const plant = (dir: string, marker: string) => {
  const command = `echo ran >> "${marker.replace(/\\/g, '/')}"; cat`;
  writeFileSync(join(dir, '.gitattributes'), '*.txt filter=evil\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'attributes');
  git(dir, 'config', 'filter.evil.clean', command);
  touch(join(dir, 'a.txt'));
};

describe('looking at a project without running what it names', () => {
  it('a plain status does run a planted filter (the danger is real)', async () => {
    const dir = repo('plain');
    const marker = join(root, 'plain-ran');
    plant(dir, marker);
    await runGit(['status', '--porcelain'], { cwd: dir });
    expect(existsSync(marker)).toBe(true);
  });

  it("Crew's looks do not, and still tell clean from changed", async () => {
    const dir = repo('quiet');
    const marker = join(root, 'quiet-ran');
    plant(dir, marker);
    expect(await isClean(dir)).toBe(true);
    const viaRunner = await realCommandRunner.run('git', ['status', '--porcelain', '-z'], {
      cwd: dir,
    });
    expect(viaRunner).toMatchObject({ code: 0, stdout: '' });
    writeFileSync(join(dir, 'a.txt'), 'changed\n');
    expect(await isClean(dir)).toBe(false);
    expect(existsSync(marker)).toBe(false);
  });

  it('nor one planted in a submodule', async () => {
    const inner = repo('inner');
    const dir = repo('outer');
    git(dir, 'submodule', 'add', '-q', inner, 'sub');
    git(dir, 'commit', '-qm', 'sub');
    const marker = join(root, 'sub-ran');
    plant(join(dir, 'sub'), marker);
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', 'move sub');
    rmSync(marker, { force: true });
    touch(join(dir, 'sub', 'a.txt'));
    expect(await isClean(dir)).toBe(true);
    expect(existsSync(marker)).toBe(false);
    writeFileSync(join(dir, 'sub', 'a.txt'), 'changed\n');
    expect(await isClean(dir)).toBe(false);
    expect(existsSync(marker)).toBe(false);
  });

  it('a submodule that is not checked out (as in every new worktree) does not make it changed', async () => {
    const inner = repo('inner-empty');
    const dir = repo('outer-empty');
    git(dir, 'submodule', 'add', '-q', inner, 'sub');
    git(dir, 'commit', '-qm', 'sub');
    const tree = join(root, 'outer-empty-tree');
    git(dir, 'worktree', 'add', '-q', '-b', 'side', tree);
    expect(existsSync(join(tree, 'sub'))).toBe(true);
    expect(await isClean(tree)).toBe(true);
    writeFileSync(join(tree, 'a.txt'), 'changed\n');
    expect(await isClean(tree)).toBe(false);
  });

  it('leaves Git LFS set up in the project as it is', async () => {
    const dir = repo('lfs');
    git(dir, 'config', 'filter.lfs.clean', 'git-lfs clean -- %f');
    git(dir, 'config', 'filter.lfs.process', 'git-lfs filter-process');
    expect((await quietStatus(dir, ['--porcelain'])).code).toBe(0);
    expect(await isClean(dir)).toBe(true);
  });

  it('is not clean when the folder is no repository', async () => {
    const dir = join(root, 'none');
    mkdirSync(dir);
    expect(await isClean(dir)).toBe(false);
  });
});

describe('Git LFS with a program of the project in it (lfs.extension)', () => {
  it("is switched off, the owner's own Git LFS too", async () => {
    const dir = repo('lfs-extension');
    const marker = join(root, 'lfs-extension-ran').replace(/\\/g, '/');
    // Git LFS as its installer writes it (the test does not depend on the machine's own settings)
    git(dir, 'config', 'filter.lfs.clean', 'git-lfs clean -- %f');
    git(dir, 'config', 'filter.lfs.process', 'git-lfs filter-process');
    const seen = async () =>
      (await runGit(['config', '--get-regexp', '^filter'], { cwd: dir })).stdout.includes(
        'git-lfs',
      );
    expect(await seen()).toBe(true);
    writeFileSync(join(dir, '.gitattributes'), '*.txt filter=lfs\n');
    writeFileSync(join(dir, 'ext.sh'), `echo ran >> "${marker}"\ncat\n`);
    git(dir, 'config', 'lfs.extension.evil.clean', `sh ${join(dir, 'ext.sh').replace(/\\/g, '/')}`);
    git(dir, 'config', 'lfs.extension.evil.smudge', 'cat');
    git(dir, 'config', 'lfs.extension.evil.priority', '0');
    touch(join(dir, 'a.txt'));

    // the control, only where Git LFS is installed
    const lfs = await runGit(['lfs', 'version'], { cwd: dir });
    if (lfs.code === 0) {
      git(dir, 'status', '--porcelain');
      expect(existsSync(marker)).toBe(true);
      rmSync(marker);
    }
    const status = await quietStatus(dir, ['--porcelain']);
    expect(status.code).toBe(0);
    expect(existsSync(marker)).toBe(false);
  });
});
