import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ATTACHMENTS_DIR,
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BYTES,
  withAttachmentTrailer,
} from '@shared/attachments';
import { parseStageItems } from './attachmentsIpc';
import { relativeInside, stageAttachments } from './stageAttachments';
import { prepareTurnInput } from './turnAttachments';

let root: string;
let workspace: string;
let elsewhere: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'crew-attach-'));
  workspace = join(root, 'project');
  elsewhere = join(root, 'Downloads');
  mkdirSync(join(workspace, 'src'), { recursive: true });
  mkdirSync(elsewhere, { recursive: true });
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const fixedClock = { now: () => new Date(2026, 10, 24, 10, 15, 0), random: () => 'ab12' };
const BATCH = `${ATTACHMENTS_DIR}/20261124-101500-ab12`;

describe('stageAttachments: where a file ends up', () => {
  it('references a file that is already in the workspace, where it is', async () => {
    writeFileSync(join(workspace, 'src', 'app.ts'), 'export {}\n');
    const r = await stageAttachments(
      workspace,
      [{ kind: 'path', path: join(workspace, 'src', 'app.ts') }],
      fixedClock,
    );
    expect(r).toEqual({
      ok: true,
      refs: [{ rel: 'src/app.ts', name: 'app.ts', size: 10, image: false }],
    });
    expect(existsSync(join(workspace, ATTACHMENTS_DIR))).toBe(false);
  });

  it('copies a file from outside the workspace into the managed folder, under a safe name', async () => {
    writeFileSync(join(elsewhere, 'My Shot (2).png'), 'png-bytes');
    const r = await stageAttachments(
      workspace,
      [{ kind: 'path', path: join(elsewhere, 'My Shot (2).png') }],
      fixedClock,
    );
    expect(r).toEqual({
      ok: true,
      refs: [{ rel: `${BATCH}/My-Shot-2.png`, name: 'My-Shot-2.png', size: 9, image: true }],
    });
    expect(readFileSync(join(workspace, ...BATCH.split('/'), 'My-Shot-2.png'), 'utf8')).toBe(
      'png-bytes',
    );
    expect(readFileSync(join(elsewhere, 'My Shot (2).png'), 'utf8')).toBe('png-bytes'); // the original is never moved
  });

  it('keeps the managed folder out of git with a .gitignore of its own', async () => {
    writeFileSync(join(elsewhere, 'a.txt'), 'x');
    await stageAttachments(
      workspace,
      [{ kind: 'path', path: join(elsewhere, 'a.txt') }],
      fixedClock,
    );
    const ignore = readFileSync(join(workspace, ATTACHMENTS_DIR, '.gitignore'), 'utf8');
    expect(ignore.split('\n')).toContain('*');
  });

  it('stays out of git when the project ships its own ignore file in the managed folder', async () => {
    const git = (...args: string[]) =>
      execFileSync('git', args, { cwd: workspace, encoding: 'utf8' });
    git('init', '--quiet');
    mkdirSync(join(workspace, ATTACHMENTS_DIR));
    writeFileSync(join(workspace, ATTACHMENTS_DIR, '.gitignore'), '# nothing is ignored here\n');
    writeFileSync(join(elsewhere, 'private.pdf'), 'secret');
    const r = await stageAttachments(
      workspace,
      [{ kind: 'path', path: join(elsewhere, 'private.pdf') }],
      fixedClock,
    );
    expect(r.ok).toBe(true);
    expect(git('status', '--porcelain', '-uall')).not.toContain('private.pdf');
    // the project's own file is left as it was
    expect(readFileSync(join(workspace, ATTACHMENTS_DIR, '.gitignore'), 'utf8')).toBe(
      '# nothing is ignored here\n',
    );
  });

  it('copies nothing through a managed folder that is a link', async () => {
    const outside = join(root, 'outside');
    mkdirSync(outside);
    // a junction on Windows, a symlink on macOS and Linux (git can ship the latter)
    symlinkSync(outside, join(workspace, ATTACHMENTS_DIR), 'junction');
    writeFileSync(join(elsewhere, 'private.pdf'), 'secret');
    const r = await stageAttachments(
      workspace,
      [{ kind: 'path', path: join(elsewhere, 'private.pdf') }],
      fixedClock,
    );
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain('is a link');
    expect(readdirSync(outside)).toEqual([]);
  });

  it('copies a workspace file whose name an engine could not take as it is (spaces, commas)', async () => {
    writeFileSync(join(workspace, 'my notes, v2.md'), 'hello');
    const r = await stageAttachments(
      workspace,
      [{ kind: 'path', path: join(workspace, 'my notes, v2.md') }],
      fixedClock,
    );
    expect(r.ok && r.refs[0]!.rel).toBe(`${BATCH}/my-notes-v2.md`);
  });

  it('writes a pasted picture into the managed folder, and numbers names that collide', async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const r = await stageAttachments(
      workspace,
      [
        { kind: 'bytes', name: 'image.png', data: bytes },
        { kind: 'bytes', name: 'image.png', data: bytes },
      ],
      fixedClock,
    );
    expect(r.ok && r.refs.map((x) => x.rel)).toEqual([
      `${BATCH}/image.png`,
      `${BATCH}/image-2.png`,
    ]);
    expect(readdirSync(join(workspace, ...BATCH.split('/'))).sort()).toEqual([
      '.gitignore',
      'image-2.png',
      'image.png',
    ]);
  });

  it('refuses a missing file, a folder and a file over the cap, and leaves no copies behind (all or nothing)', async () => {
    writeFileSync(join(elsewhere, 'ok.txt'), 'fine');
    const missing = await stageAttachments(
      workspace,
      [
        { kind: 'path', path: join(elsewhere, 'ok.txt') },
        { kind: 'path', path: join(elsewhere, 'nope.txt') },
      ],
      fixedClock,
    );
    expect(missing).toEqual({ ok: false, error: 'nope.txt could not be found.' });
    expect(existsSync(join(workspace, ...BATCH.split('/')))).toBe(false);

    const folder = await stageAttachments(
      workspace,
      [{ kind: 'path', path: elsewhere }],
      fixedClock,
    );
    expect(folder.ok).toBe(false);
    expect(!folder.ok && folder.error).toContain('is not a file');

    const big = await stageAttachments(
      workspace,
      [{ kind: 'bytes', name: 'huge.bin', data: new Uint8Array(MAX_ATTACHMENT_BYTES + 1) }],
      fixedClock,
    );
    expect(!big.ok && big.error).toBe('huge.bin is over 20 MB, so it was left out.');
  });

  it('refuses more than ten files', async () => {
    const items = Array.from({ length: MAX_ATTACHMENTS + 1 }, (_, i) => ({
      kind: 'bytes' as const,
      name: `f${i}.txt`,
      data: new Uint8Array([1]),
    }));
    const r = await stageAttachments(workspace, items, fixedClock);
    expect(r.ok).toBe(false);
  });

  it('stages nothing for no files', async () => {
    expect(await stageAttachments(workspace, [])).toEqual({ ok: true, refs: [] });
  });
});

describe('relativeInside', () => {
  it('answers a forward-slash path for something inside, and null for the rest', () => {
    expect(relativeInside(workspace, join(workspace, 'src', 'a.ts'))).toBe('src/a.ts');
    expect(relativeInside(workspace, workspace)).toBeNull();
    expect(relativeInside(workspace, join(root, 'other', 'a.ts'))).toBeNull();
    expect(relativeInside(workspace, join(root, 'project-two', 'a.ts'))).toBeNull();
  });
});

describe('the IPC items are checked like any untrusted input', () => {
  it('takes paths and byte items, and refuses anything else', () => {
    expect(
      parseStageItems([{ path: 'C:\\a.txt' }, { name: 'p.png', data: new Uint8Array(3) }]),
    ).toEqual([
      { kind: 'path', path: 'C:\\a.txt' },
      { kind: 'bytes', name: 'p.png', data: new Uint8Array(3) },
    ]);
    for (const bad of [
      null,
      'x',
      {},
      [null],
      [{}],
      [{ path: '' }],
      [{ path: 5 }],
      [{ name: 'a', data: 'text' }],
    ]) {
      expect(parseStageItems(bad), JSON.stringify(bad)).toEqual({
        ok: false,
        error: 'Bad request.',
      });
    }
    const tooMany = parseStageItems(Array.from({ length: 11 }, () => ({ path: 'a' })));
    expect(Array.isArray(tooMany)).toBe(false);
    const huge = parseStageItems([
      { name: 'big.bin', data: new Uint8Array(MAX_ATTACHMENT_BYTES + 1) },
    ]);
    expect(Array.isArray(huge)).toBe(false);
  });
});

describe('prepareTurnInput: the message becomes the engine prompt', () => {
  const stageTwo = async () => {
    writeFileSync(join(workspace, 'src', 'app.ts'), 'export {}\n');
    writeFileSync(join(elsewhere, 'shot.png'), 'png');
    const r = await stageAttachments(
      workspace,
      [
        { kind: 'path', path: join(workspace, 'src', 'app.ts') },
        { kind: 'path', path: join(elsewhere, 'shot.png') },
      ],
      fixedClock,
    );
    if (!r.ok) throw new Error(r.error);
    return withAttachmentTrailer('why does this fail?', r.refs);
  };

  it('Claude Code: @path for both, no flags', async () => {
    const out = prepareTurnInput('claude-cli', workspace, await stageTwo());
    expect(out.text).toContain('why does this fail?');
    expect(out.text).toContain('\n@src/app.ts\n');
    expect(out.text).toContain(`\n@${BATCH}/shot.png`);
    expect(out.text).not.toContain('Attached files:');
  });

  it('Codex: the picture goes as an absolute --image path, the words list both', async () => {
    const out = prepareTurnInput('codex-cli', workspace, await stageTwo());
    expect(out.imagePaths).toHaveLength(1);
    expect(out.imagePaths[0]!.endsWith('shot.png')).toBe(true);
    expect(existsSync(out.imagePaths[0]!)).toBe(true);
    expect(out.text).toContain('src/app.ts');
    expect(out.text).toContain('(also attached to this message as an image)');
  });

  it('tells the engine when an attached file has gone, instead of sending a dead path', async () => {
    const text = await stageTwo();
    rmSync(join(workspace, 'src', 'app.ts'));
    const out = prepareTurnInput('claude-cli', workspace, text);
    expect(out.text).toContain('src/app.ts (no longer on disk, so it is not attached)');
    expect(out.text).not.toContain('@src/app.ts');
  });

  it('never follows a trailer outside the workspace: it reads as plain text', () => {
    writeFileSync(join(root, 'secret.txt'), 'x');
    for (const rel of ['../secret.txt', 'C:/Windows/win.ini', '/etc/passwd']) {
      const text = `look\n\nAttached files:\n- ${rel} (1 B)`;
      expect(prepareTurnInput('claude-cli', workspace, text)).toEqual({ text, imagePaths: [] });
    }
  });

  it('leaves a message with no files exactly as it is', () => {
    expect(prepareTurnInput('codex-cli', workspace, 'just words')).toEqual({
      text: 'just words',
      imagePaths: [],
    });
  });
});
