// A project folder is hostile ground

import { execFile } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { realCommandRunner } from '../github/ghRunner';
import { isRepo, runGit } from './git';
import { isClean } from './quietStatus';

const run = promisify(execFile);
const KEY = 'NoDefaultCurrentDirectoryInExePath';
const WHOAMI = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'whoami.exe');

let root = '';
let savedKey: string | undefined;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'crew-git-safety-'));
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});
beforeEach(() => {
  // It is set in a Claude Code shell, which would hide the bug: the tests run without it.
  savedKey = process.env[KEY];
  delete process.env[KEY];
});
afterEach(() => {
  if (savedKey === undefined) delete process.env[KEY];
  else process.env[KEY] = savedKey;
});

const mark = (file: string): string => `echo ran >> "${file.replace(/\\/g, '/')}"; false`;

describe.runIf(process.platform === 'win32' && existsSync(WHOAMI))(
  'a program in the project folder (Windows)',
  () => {
    it('is not run in place of git', async () => {
      const folder = mkdtempSync(join(root, 'proj-'));
      copyFileSync(WHOAMI, join(folder, 'git.exe')); // a harmless stand-in
      const result = await runGit(['--version'], { cwd: folder });
      expect(result.stdout).not.toMatch(/Invalid argument/i);
      expect(result.stderr).not.toMatch(/Invalid argument/i);
      expect(result.code === 0 ? result.stdout : '').toMatch(/^git version/);
    });

    it('is not run in place of gh', async () => {
      const folder = mkdtempSync(join(root, 'proj-'));
      copyFileSync(WHOAMI, join(folder, 'gh.exe'));
      const result = await realCommandRunner.run('gh', ['--version'], { cwd: folder });
      // the real gh answers --version with 0; the stand-in ends with 1; no gh installed is reported
      // as missing
      expect(result.missing || result.code === 0).toBe(true);
    });
  },
);

describe('a repository config that names a program', () => {
  it('does not run core.fsmonitor on status', async () => {
    const repo = mkdtempSync(join(root, 'repo-'));
    const hit = join(repo, 'hit.txt');
    await run('git', ['init', '--quiet'], { cwd: repo });
    writeFileSync(join(repo, 'a.txt'), 'x');
    await run('git', ['config', 'core.fsmonitor', mark(hit)], { cwd: repo });

    // the control: plain git does run it, so this test would catch a missing guard
    await run('git', ['status', '--porcelain'], { cwd: repo });
    expect(existsSync(hit)).toBe(true);
    rmSync(hit);

    const status = await runGit(['status', '--porcelain'], { cwd: repo });
    expect(status.code).toBe(0);
    expect(existsSync(hit)).toBe(false);
    await runGit(['ls-files', '-z', '-o', '-i', '--exclude-standard', '--directory'], {
      cwd: repo,
    });
    expect(existsSync(hit)).toBe(false);
  });

  it('keeps the snapshot-style call (git dir and work tree named) working', async () => {
    const work = mkdtempSync(join(root, 'work-'));
    const shadow = join(root, `shadow-${Date.now()}`);
    expect((await runGit(['init', '--quiet', '--bare', shadow], { cwd: root })).code).toBe(0);
    writeFileSync(join(work, 'a.txt'), 'x');
    const files = await runGit(['ls-files', '-z', '-o'], {
      gitDir: shadow,
      workTree: work,
      cwd: work,
    });
    expect(files.code).toBe(0);
    expect(files.stdout).toContain('a.txt');
  });
});

describe('a repository that makes git run a program in a roundabout way', () => {
  const as = [
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@example.invalid',
    '-c',
    'core.autocrlf=false',
  ];
  async function committed(): Promise<string> {
    const repo = mkdtempSync(join(root, 'round-'));
    await run('git', ['init', '--quiet', '-b', 'main'], { cwd: repo });
    writeFileSync(join(repo, 'a.txt'), 'x');
    await run('git', [...as, 'add', '-A'], { cwd: repo });
    await run('git', [...as, 'commit', '-qm', 'one'], { cwd: repo });
    return repo;
  }

  it('does not fetch a missing object of a "partial clone" through its ssh command', async () => {
    const repo = await committed();
    const hit = join(root, `fetch-${Date.now()}.txt`);
    const tree = (await run('git', ['rev-parse', 'HEAD^{tree}'], { cwd: repo })).stdout.trim();
    rmSync(join(repo, '.git', 'objects', tree.slice(0, 2), tree.slice(2)), { force: true });
    for (const [key, value] of [
      ['core.repositoryformatversion', '1'],
      ['extensions.partialClone', 'origin'],
      ['remote.origin.promisor', 'true'],
      ['remote.origin.url', 'ssh://host.invalid/x'],
      ['core.sshCommand', mark(hit)],
    ] as const)
      await run('git', ['config', key, value], { cwd: repo });

    // the control: plain git does run it
    await run('git', ['status', '--porcelain'], { cwd: repo }).catch(() => undefined);
    expect(existsSync(hit)).toBe(true);
    rmSync(hit);

    expect(await isClean(repo)).toBe(false);
    await runGit(['rev-list', '--objects', '--all'], { cwd: repo });
    expect(existsSync(hit)).toBe(false);
  });

  it('does not check the signature of a stash entry with its gpg program', async () => {
    const repo = await committed();
    const hit = join(root, `gpg-${Date.now()}.txt`);
    const program = join(repo, 'gpg.sh');
    writeFileSync(program, `#!/bin/sh\necho ran >> "${hit.replace(/\\/g, '/')}"\n`, {
      mode: 0o755,
    });
    const tree = (await run('git', ['rev-parse', 'HEAD^{tree}'], { cwd: repo })).stdout.trim();
    const raw = join(repo, 'raw');
    writeFileSync(
      raw,
      `tree ${tree}\nauthor t <t@example.invalid> 1700000000 +0000\ncommitter t <t@example.invalid> 1700000000 +0000\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n aaaa\n -----END PGP SIGNATURE-----\n\nWIP\n`,
    );
    const made = await run('git', ['hash-object', '-t', 'commit', '-w', raw], { cwd: repo });
    await run(
      'git',
      [...as, 'update-ref', '--create-reflog', '-m', 's', 'refs/stash', made.stdout.trim()],
      { cwd: repo },
    );
    await run('git', ['config', 'gpg.program', program.replace(/\\/g, '/')], { cwd: repo });
    await run('git', ['config', 'log.showSignature', 'true'], { cwd: repo });

    await run('git', ['stash', 'list'], { cwd: repo });
    expect(existsSync(hit)).toBe(true);
    rmSync(hit);

    expect((await runGit(['stash', 'list'], { cwd: repo })).stdout).toContain('stash@{0}');
    expect(existsSync(hit)).toBe(false);
  });
});

describe('a folder that only looks like a repository', () => {
  it('is not a repository, and its config is not read', async () => {
    const folder = mkdtempSync(join(root, 'looks-'));
    const hit = join(folder, 'hit.txt');
    await run('git', ['init', '--quiet', '--bare', folder]);
    writeFileSync(
      join(folder, 'config'),
      `[core]\n\trepositoryformatversion = 0\n\tbare = false\n\tworktree = .\n\tfsmonitor = "${mark(hit)}"\n`,
    );
    writeFileSync(join(folder, 'a.txt'), 'x');

    // the control: plain git finds it and runs the planted command
    await run('git', ['ls-files', '-o'], { cwd: folder }).catch(() => undefined);
    expect(existsSync(hit)).toBe(true);
    rmSync(hit);

    expect(await isRepo(folder)).toBe(false);
    await runGit(['ls-files', '-z', '-o', '-i', '--exclude-standard', '--directory'], {
      cwd: folder,
    });
    await runGit(['status', '--porcelain'], { cwd: folder });
    expect(existsSync(hit)).toBe(false);
  });

  it('still works as a named git directory', async () => {
    const shadow = mkdtempSync(join(root, 'named-'));
    await run('git', ['init', '--quiet', '--bare', shadow]);
    mkdirSync(join(shadow, 'info'), { recursive: true });
    const result = await runGit(['rev-parse', '--git-dir'], { gitDir: shadow, cwd: root });
    expect(result.code).toBe(0);
  });
});
