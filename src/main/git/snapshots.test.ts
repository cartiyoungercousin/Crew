import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedDefaultAgent } from '../storage/agents';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { listSnapshotRows } from '../storage/snapshots';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage';
import { mintConfirm } from './confirm';
import { rewindSubject, SnapshotService, snapshotRef, refSafe } from './snapshots';
// Real git and child processes are slow on Windows under a busy full-suite run; give these tests
// room
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let base: string;
let db: Db;
let agentId: string;
let workspace: string;
let busy: boolean;
let service: SnapshotService;
let clock: number;

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim();

function makeService(extra: Partial<ConstructorParameters<typeof SnapshotService>[0]> = {}) {
  return new SnapshotService({
    db,
    shadowRoot: join(base, 'user data', 'snapshots'),
    getAgent: (id) => (id === agentId ? { workspacePath: workspace, busy } : undefined),
    now: () => ++clock,
    ...extra,
  });
}

const write = (rel: string, text: string) => {
  const abs = join(workspace, rel);
  mkdirSync(join(abs, '..'), { recursive: true });
  writeFileSync(abs, text);
};
const read = (rel: string) => readFileSync(join(workspace, rel), 'utf8');
const has = (rel: string) => existsSync(join(workspace, rel));
const confirm = (turnId: string) => mintConfirm('rewind', rewindSubject(agentId, turnId));

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'crew snap '));
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  agentId = seedDefaultAgent(db, base)!.id;
  workspace = join(base, 'My Project (x)');
  mkdirSync(workspace, { recursive: true });
  busy = false;
  clock = 1000;
  service = makeService();
});
afterEach(() => {
  db.close();
  rmSync(base, { recursive: true, force: true });
});

const snap = async (turnId: string, signal?: AbortSignal) => {
  const result = await service.snapshot(agentId, turnId, workspace, signal ? { signal } : {});
  if (!result.ok) throw new Error(result.error);
  return result.snapshot;
};

describe('snapshot + rewind in a plain folder', () => {
  it('rewind restores content, deletes files added later, restores deleted ones, keeps ignored files', async () => {
    write('.gitignore', '*.log\n');
    write('a.txt', 'one');
    write('sub/b.txt', 'bee');
    write('a[1].txt', 'glob name');
    write('keep.log', 'ignored from the start');
    write('node_modules/pkg/index.js', 'default exclude');
    const s1 = await snap('turn-1');
    expect(s1.restorable).toBe(true);
    expect(s1.ref).toBe('refs/crew/' + agentId + '/turn-1');
    expect(s1.fileCount).toBe(4); // .gitignore, a.txt, sub/b.txt, a[1].txt

    // the agent works
    write('a.txt', 'TWO');
    write('c.txt', 'new file');
    write('deep/er/d.txt', 'new, in a new folder');
    write('keep.log', 'changed while ignored');
    write('later.log', 'ignored and new');
    rmSync(join(workspace, 'sub', 'b.txt'));
    rmSync(join(workspace, 'a[1].txt'));

    const preview = await service.previewRewind(agentId, 'turn-1');
    expect(preview).toEqual({
      ok: true,
      changed: ['a.txt'],
      added: ['c.txt', 'deep/er/d.txt'],
      removed: ['a[1].txt', 'sub/b.txt'],
    });
    // the preview changed nothing
    expect(read('a.txt')).toBe('TWO');
    expect(has('c.txt')).toBe(true);

    const result = await service.rewind(agentId, 'turn-1', { confirmToken: confirm('turn-1') });
    expect(result).toMatchObject({
      ok: true,
      changed: ['a.txt'],
      added: ['c.txt', 'deep/er/d.txt'],
      removed: ['a[1].txt', 'sub/b.txt'],
    });
    expect(read('a.txt')).toBe('one');
    expect(read('sub/b.txt')).toBe('bee');
    expect(read('a[1].txt')).toBe('glob name');
    expect(has('c.txt')).toBe(false);
    expect(has('deep')).toBe(false);
    // ignored files are left exactly as they were
    expect(read('keep.log')).toBe('changed while ignored');
    expect(read('later.log')).toBe('ignored and new');
    expect(read('node_modules/pkg/index.js')).toBe('default exclude');
  });

  it('rewind of a rewind brings the work back', async () => {
    write('a.txt', 'v1');
    await snap('turn-1');
    write('a.txt', 'v2 (the work)');
    write('new.txt', 'created in turn 1');

    const first = await service.rewind(agentId, 'turn-1', { confirmToken: confirm('turn-1') });
    if (!first.ok) throw new Error(first.error);
    expect(read('a.txt')).toBe('v1');
    expect(has('new.txt')).toBe(false);
    expect(first.safety.turnId).toMatch(/^pre-rewind-/);
    expect(first.safety.restorable).toBe(true);

    const undo = await service.rewind(agentId, first.safety.turnId, {
      confirmToken: confirm(first.safety.turnId),
    });
    expect(undo.ok).toBe(true);
    expect(read('a.txt')).toBe('v2 (the work)');
    expect(read('new.txt')).toBe('created in turn 1');
  });

  it('each snapshot has the previous one as its parent and lists newest first', async () => {
    write('a.txt', '1');
    await snap('turn-1');
    write('a.txt', '2');
    await snap('turn-2');
    write('a.txt', '3');
    await snap('turn-3');
    const shadow = service.shadowDirFor(workspace);
    const count = git(
      base,
      `--git-dir=${shadow}`,
      'rev-list',
      '--count',
      snapshotRef(agentId, 'turn-3'),
    );
    expect(count).toBe('3');
    expect(service.listSnapshots(agentId).map((s) => s.turnId)).toEqual([
      'turn-3',
      'turn-2',
      'turn-1',
    ]);
    // rewinding to the middle one gives its content
    const result = await service.rewind(agentId, 'turn-2', { confirmToken: confirm('turn-2') });
    expect(result.ok).toBe(true);
    expect(read('a.txt')).toBe('2');
  });

  it('works on an empty folder and on files with unusual names', async () => {
    const empty = await snap('turn-1');
    expect(empty).toMatchObject({ restorable: true, fileCount: 0 });
    write('ünï cödé.txt', 'x');
    write('with space/inner file.txt', 'y');
    write('-dash.txt', 'z');
    const result = await service.rewind(agentId, 'turn-1', { confirmToken: confirm('turn-1') });
    expect(result).toMatchObject({
      ok: true,
      added: ['-dash.txt', 'with space/inner file.txt', 'ünï cödé.txt'].sort(),
    });
    expect(readdirSync(workspace)).toEqual([]);
  });

  it('does not rewrite line endings or run filters from .gitattributes', async () => {
    write('.gitattributes', '* text=auto eol=lf\n*.bin filter=lfs diff=lfs merge=lfs -text\n');
    writeFileSync(join(workspace, 'crlf.txt'), 'a\r\nb\r\n');
    await snap('turn-1');
    writeFileSync(join(workspace, 'crlf.txt'), 'changed');
    const result = await service.rewind(agentId, 'turn-1', { confirmToken: confirm('turn-1') });
    expect(result.ok).toBe(true);
    expect(readFileSync(join(workspace, 'crlf.txt'), 'utf8')).toBe('a\r\nb\r\n');
  });
});

describe('snapshot + rewind in a git repository', () => {
  const gitFiles = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? gitFiles(join(dir, e.name)) : [join(dir, e.name)],
    );
  const fingerprint = () =>
    gitFiles(join(workspace, '.git'))
      .map((f) => `${relative(workspace, f)} ${statSync(f).size} ${statSync(f).mtimeMs}`)
      .sort()
      .join('\n');
  const sha = (file: string) => createHash('sha1').update(readFileSync(file)).digest('hex');

  beforeEach(() => {
    git(workspace, 'init', '-q', '-b', 'main');
    git(workspace, 'config', 'user.email', 'o@example.com');
    git(workspace, 'config', 'user.name', 'Owner');
    write('.gitignore', 'dist/\n*.tmp\n');
    write('src/app.ts', 'export const a = 1;\n');
    write('README.md', '# hi\n');
    git(workspace, 'add', '-A');
    git(workspace, 'commit', '-q', '-m', 'first');
  });

  it("never touches the owner's repository: refs, index, HEAD, config, hooks and every file under .git", async () => {
    // an ignored file and an untracked file already exist
    write('dist/out.js', 'built');
    write('notes.txt', 'untracked');
    const refsBefore = git(workspace, 'for-each-ref');
    const indexBefore = sha(join(workspace, '.git', 'index'));
    const headBefore = readFileSync(join(workspace, '.git', 'HEAD'), 'utf8');
    const fingerprintBefore = fingerprint();

    await snap('turn-1');
    write('src/app.ts', 'export const a = 2;\n');
    write('extra.ts', 'new');
    await service.previewRewind(agentId, 'turn-1');
    await snap('turn-2');
    const result = await service.rewind(agentId, 'turn-1', { confirmToken: confirm('turn-1') });
    expect(result.ok).toBe(true);
    await service.rewind(agentId, 'turn-2', { confirmToken: confirm('turn-2') });

    expect(git(workspace, 'for-each-ref')).toBe(refsBefore);
    expect(git(workspace, 'for-each-ref', 'refs/crew')).toBe('');
    expect(sha(join(workspace, '.git', 'index'))).toBe(indexBefore);
    expect(readFileSync(join(workspace, '.git', 'HEAD'), 'utf8')).toBe(headBefore);
    expect(git(workspace, 'branch', '--list')).toBe('* main');
    expect(git(workspace, 'log', '--oneline')).toMatch(/first/);
    expect(fingerprint()).toBe(fingerprintBefore);
    // and the shadow repository lives elsewhere
    expect(service.shadowDirFor(workspace).startsWith(join(base, 'user data', 'snapshots'))).toBe(
      true,
    );
    expect(existsSync(join(service.shadowDirFor(workspace), 'HEAD'))).toBe(true);
  });

  it('respects .gitignore, .git/info/exclude and git itself; keeps ignored files across a rewind', async () => {
    writeFileSync(join(workspace, '.git', 'info', 'exclude'), 'secret.txt\n');
    write('dist/out.js', 'built');
    write('scratch.tmp', 'tmp');
    write('secret.txt', 's');
    write('notes.txt', 'untracked but not ignored');
    const s1 = await snap('turn-1');
    // .gitignore, README.md, src/app.ts, notes.txt (tracked or not, ignored ones are out)
    expect(s1.fileCount).toBe(4);
    const shadow = service.shadowDirFor(workspace);
    const files = git(
      base,
      `--git-dir=${shadow}`,
      'ls-tree',
      '-r',
      '--name-only',
      snapshotRef(agentId, 'turn-1'),
    );
    expect(files.split('\n').sort()).toEqual([
      '.gitignore',
      'README.md',
      'notes.txt',
      'src/app.ts',
    ]);

    write('dist/out.js', 'rebuilt');
    write('later.tmp', 'new ignored');
    write('src/app.ts', 'changed');
    write('added.ts', 'new');
    const result = await service.rewind(agentId, 'turn-1', { confirmToken: confirm('turn-1') });
    expect(result).toMatchObject({
      ok: true,
      changed: ['src/app.ts'],
      added: ['added.ts'],
      removed: [],
    });
    expect(read('src/app.ts')).toBe('export const a = 1;\n');
    expect(read('dist/out.js')).toBe('rebuilt');
    expect(has('later.tmp')).toBe(true);
    expect(read('secret.txt')).toBe('s');
    expect(has('added.ts')).toBe(false);
  });

  it('a file that becomes ignored after it was snapshotted is no longer treated as workspace content', async () => {
    write('later-ignored.txt', 'x');
    await snap('turn-1');
    write('.gitignore', 'dist/\n*.tmp\nlater-ignored.txt\n');
    write('later-ignored.txt', 'edited, now ignored');
    const preview = await service.previewRewind(agentId, 'turn-1');
    if (!preview.ok) throw new Error(preview.error);
    expect(preview.changed).toEqual(['.gitignore']);
    expect(preview.added).toEqual([]);
    expect(preview.removed).toEqual([]); // still on disk: not restored over
  });
});

describe('confirmation, busy agents and safety', () => {
  beforeEach(async () => {
    write('a.txt', 'before');
    await snap('turn-1');
    write('a.txt', 'after');
    write('b.txt', 'new');
  });
  const untouched = () => {
    expect(read('a.txt')).toBe('after');
    expect(has('b.txt')).toBe(true);
  };

  it('refuses without a token, with a forged one, with one for another turn, and with a spent one', async () => {
    expect(await service.rewind(agentId, 'turn-1', { confirmToken: undefined })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/confirmation/),
    });
    expect(await service.rewind(agentId, 'turn-1', { confirmToken: {} as never })).toMatchObject({
      ok: false,
    });
    expect(
      await service.rewind(agentId, 'turn-1', { confirmToken: confirm('some-other-turn') }),
    ).toMatchObject({ ok: false });
    expect(
      await service.rewind(agentId, 'turn-1', {
        confirmToken: mintConfirm('remove-worktree', rewindSubject(agentId, 'turn-1')),
      }),
    ).toMatchObject({ ok: false });
    untouched();

    const token = confirm('turn-1');
    expect((await service.rewind(agentId, 'turn-1', { confirmToken: token })).ok).toBe(true);
    write('a.txt', 'after again');
    expect((await service.rewind(agentId, 'turn-1', { confirmToken: token })).ok).toBe(false);
    expect(read('a.txt')).toBe('after again'); // the spent token did nothing
  });

  it('refuses while the agent is busy, and for unknown agents, turns and folders', async () => {
    busy = true;
    expect(
      await service.rewind(agentId, 'turn-1', { confirmToken: confirm('turn-1') }),
    ).toMatchObject({
      ok: false,
      error: expect.stringMatching(/working/),
    });
    untouched();
    busy = false;

    expect(
      await service.rewind('nobody', 'turn-1', { confirmToken: confirm('turn-1') }),
    ).toMatchObject({ ok: false });
    expect(
      await service.rewind(agentId, 'turn-99', { confirmToken: confirm('turn-99') }),
    ).toMatchObject({ ok: false });
    untouched();

    // the agent now works somewhere else: its old snapshots are not offered, and not restorable
    // there
    const other = join(base, 'other');
    mkdirSync(other);
    workspace = other;
    expect(service.listSnapshots(agentId)).toEqual([]);
    expect(
      await service.rewind(agentId, 'turn-1', { confirmToken: confirm('turn-1') }),
    ).toMatchObject({ ok: false });
    expect(readdirSync(other)).toEqual([]);
  });

  it('is blocked while another agent is running in the same folder', async () => {
    service = makeService({ isWorkspaceBusy: () => true });
    expect(
      await service.rewind(agentId, 'turn-1', { confirmToken: confirm('turn-1') }),
    ).toMatchObject({ ok: false });
    untouched();
  });

  it('does not change anything when the safety snapshot cannot be made', async () => {
    service = makeService({ limits: { maxTotalBytes: 3 } }); // now "too large"
    write('big.txt', 'x'.repeat(50));
    const result = await service.rewind(agentId, 'turn-1', { confirmToken: confirm('turn-1') });
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/safety snapshot/) });
    untouched();
  });

  it('flags the folder as locked while a rewind runs', async () => {
    const pending = service.rewind(agentId, 'turn-1', { confirmToken: confirm('turn-1') });
    expect(service.isRewinding(workspace)).toBe(true);
    await pending;
    expect(service.isRewinding(workspace)).toBe(false);
  });
});

describe('size guard, aborts and housekeeping', () => {
  it('leaves out files over the per-file limit, records a warning, and a rewind never touches them', async () => {
    service = makeService({ limits: { maxFileBytes: 100 } });
    write('small.txt', 'small');
    write('big.bin', 'x'.repeat(500));
    const s1 = await snap('turn-1');
    expect(s1.restorable).toBe(true);
    expect(s1.warning).toMatch(/1 file over 0 MB left out/);
    expect(s1.fileCount).toBe(1);

    write('small.txt', 'edited');
    write('big.bin', 'y'.repeat(600));
    write('another-big.bin', 'z'.repeat(700));
    const preview = await service.previewRewind(agentId, 'turn-1');
    expect(preview).toEqual({ ok: true, changed: ['small.txt'], added: [], removed: [] });
    await service.rewind(agentId, 'turn-1', { confirmToken: confirm('turn-1') });
    expect(read('small.txt')).toBe('small');
    expect(read('big.bin')).toBe('y'.repeat(600)); // untouched
    expect(has('another-big.bin')).toBe(true);
  });

  it('stops with a recorded warning when the total is too big: no ref, no rewind', async () => {
    service = makeService({ limits: { maxTotalBytes: 100 } });
    write('a.txt', 'x'.repeat(60));
    write('b.txt', 'x'.repeat(60));
    const s1 = await snap('turn-1');
    expect(s1).toMatchObject({ ref: '', restorable: false });
    expect(s1.warning).toMatch(/larger than/);
    const rows = listSnapshotRows(db, agentId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ ref: '', turnId: 'turn-1' });
    expect(
      await service.rewind(agentId, 'turn-1', { confirmToken: confirm('turn-1') }),
    ).toMatchObject({ ok: false });
    expect(await service.previewRewind(agentId, 'turn-1')).toMatchObject({ ok: false });
  });

  it('stops when there are too many files', async () => {
    service = makeService({ limits: { maxFiles: 2 } });
    for (const n of [1, 2, 3]) write(`f${n}.txt`, 'x');
    expect(await snap('turn-1')).toMatchObject({
      ref: '',
      warning: expect.stringMatching(/more than 2 files/),
    });
  });

  it('an aborted snapshot is recorded as "took too long" and does not throw', async () => {
    write('a.txt', 'x');
    const controller = new AbortController();
    controller.abort();
    const result = await snap('turn-1', controller.signal);
    expect(result).toMatchObject({ ref: '', restorable: false });
    expect(result.warning).toMatch(/too long/);
    // the next one works normally
    expect((await snap('turn-2')).restorable).toBe(true);
  });

  it('keeps only the newest snapshots per agent', async () => {
    service = makeService({ limits: { keep: 2 } });
    write('a.txt', '1');
    for (const n of [1, 2, 3, 4]) await snap(`turn-${n}`);
    expect(service.listSnapshots(agentId).map((s) => s.turnId)).toEqual(['turn-4', 'turn-3']);
    const shadow = service.shadowDirFor(workspace);
    expect(
      git(base, `--git-dir=${shadow}`, 'for-each-ref', '--format=%(refname)', 'refs/crew'),
    ).toBe([snapshotRef(agentId, 'turn-3'), snapshotRef(agentId, 'turn-4')].join('\n'));
  });

  it('reports each saved snapshot to the listener', async () => {
    const seen: string[][] = [];
    service = makeService({ onChanged: (c) => seen.push(c.snapshots.map((s) => s.turnId)) });
    write('a.txt', '1');
    await snap('turn-1');
    await snap('turn-2');
    expect(seen).toEqual([['turn-1'], ['turn-2', 'turn-1']]);
  });

  it('two snapshots at once are serialised and both succeed', async () => {
    write('a.txt', '1');
    const [x, y] = await Promise.all([
      service.snapshot(agentId, 'turn-1', workspace),
      service.snapshot(agentId, 'turn-2', workspace),
    ]);
    expect(x.ok && y.ok).toBe(true);
    expect(service.listSnapshots(agentId)).toHaveLength(2);
  });

  it('a snapshot for a missing agent fails softly', async () => {
    const result = await service.snapshot('nobody', 'turn-1', workspace);
    expect(result.ok).toBe(false);
  });

  it('makes ref-safe names', () => {
    expect(refSafe('turn-abc.1')).toBe('turn-abc.1');
    expect(refSafe('a b/c..d~e^f:g')).toBe('a_b_c_d_e_f_g');
    expect(refSafe('x.lock')).toBe('x_lock');
    expect(refSafe('..')).toBe('_');
    expect(snapshotRef('id', 'turn 1')).toBe('refs/crew/id/turn_1');
  });
});

describe('warm-up and growing files', () => {
  it('warm() prepares the shadow repository, records nothing and never throws', async () => {
    write('a.txt', 'one');
    await service.warm(workspace);
    expect(listSnapshotRows(db, agentId)).toEqual([]);
    expect(existsSync(join(service.shadowDirFor(workspace), 'HEAD'))).toBe(true);
    await service.warm(workspace); // once per folder
    await service.warm(join(base, 'does not exist'));
    const s1 = await snap('turn-1');
    expect(s1).toMatchObject({ restorable: true, fileCount: 1 });
  });

  it('a file that grows past the limit leaves the snapshot instead of keeping its old version', async () => {
    service = makeService({ limits: { maxFileBytes: 100 } });
    write('grows.txt', 'small');
    await snap('turn-1');
    write('grows.txt', 'x'.repeat(500));
    const s2 = await snap('turn-2');
    expect(s2.warning).toMatch(/1 file over/);
    const shadow = service.shadowDirFor(workspace);
    expect(
      git(
        base,
        `--git-dir=${shadow}`,
        'ls-tree',
        '-r',
        '--name-only',
        snapshotRef(agentId, 'turn-2'),
      ),
    ).toBe('');
  });
});
