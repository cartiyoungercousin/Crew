import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkTranscriptPath, isInside, transcriptRoot } from './transcriptPath';

let base: string;
let root: string; // <config>/projects
let file: string;

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'crew-tpath-'));
  root = join(base, 'config', 'projects');
  mkdirSync(join(root, 'proj'), { recursive: true });
  file = join(root, 'proj', 'session.jsonl');
  writeFileSync(file, '{}\n');
});

afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

describe('transcriptRoot', () => {
  it('is ~/.claude/projects by default', () => {
    expect(transcriptRoot({}, join('home', 'me'))).toBe(join('home', 'me', '.claude', 'projects'));
  });

  it('is <CLAUDE_CONFIG_DIR>/projects when the variable is set', () => {
    expect(transcriptRoot({ CLAUDE_CONFIG_DIR: join('x', 'cfg') }, 'home')).toBe(
      join('x', 'cfg', 'projects'),
    );
  });

  it('ignores an empty or blank variable', () => {
    expect(transcriptRoot({ CLAUDE_CONFIG_DIR: '  ' }, 'h')).toBe(join('h', '.claude', 'projects'));
    expect(transcriptRoot({ CLAUDE_CONFIG_DIR: '' }, 'h')).toBe(join('h', '.claude', 'projects'));
  });
});

describe('checkTranscriptPath', () => {
  it('accepts a .jsonl file under the root and returns its real path', async () => {
    const result = await checkTranscriptPath(file, root);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.realPath.toLowerCase()).toContain('session.jsonl');
  });

  it('refuses a file outside the root', async () => {
    const outside = join(base, 'other.jsonl');
    writeFileSync(outside, '{}\n');
    expect(await checkTranscriptPath(outside, root)).toEqual({ ok: false, reason: 'outside' });
  });

  it('refuses a sibling folder whose name merely starts with "projects"', async () => {
    const evil = join(base, 'config', 'projects-evil');
    mkdirSync(evil);
    const target = join(evil, 'x.jsonl');
    writeFileSync(target, '{}\n');
    expect(await checkTranscriptPath(target, root)).toEqual({ ok: false, reason: 'outside' });
  });

  it('refuses ".." tricks that leave the root', async () => {
    const outside = join(base, 'config', 'secret.jsonl');
    writeFileSync(outside, '{}\n');
    const sneaky = join(root, 'proj', '..', '..', 'secret.jsonl');
    expect(await checkTranscriptPath(sneaky, root)).toEqual({ ok: false, reason: 'outside' });
  });

  it('refuses the Claude login file and any non-.jsonl file', async () => {
    const credentials = join(base, 'config', '.credentials.json');
    writeFileSync(credentials, '{}');
    expect((await checkTranscriptPath(credentials, root)).ok).toBe(false);
    const other = join(root, 'proj', 'notes.json');
    writeFileSync(other, '{}');
    expect(await checkTranscriptPath(other, root)).toEqual({ ok: false, reason: 'invalid' });
    const noExt = join(root, 'proj', 'session');
    writeFileSync(noExt, '{}');
    expect((await checkTranscriptPath(noExt, root)).ok).toBe(false);
  });

  it('refuses things that are not usable paths', async () => {
    for (const bad of [undefined, null, 5, {}, '', 'relative/session.jsonl', 'a\0b.jsonl']) {
      expect((await checkTranscriptPath(bad, root)).ok, String(bad)).toBe(false);
    }
    expect((await checkTranscriptPath('x'.repeat(5000) + '.jsonl', root)).ok).toBe(false);
  });

  it('says "missing" for a file that does not exist (yet)', async () => {
    expect(await checkTranscriptPath(join(root, 'proj', 'later.jsonl'), root)).toEqual({
      ok: false,
      reason: 'missing',
    });
  });

  it('refuses everything when the projects folder does not exist', async () => {
    expect((await checkTranscriptPath(file, join(base, 'nowhere'))).ok).toBe(false);
  });

  it.runIf(process.platform === 'win32')(
    'does not look up a network path (Windows would contact that host)',
    async () => {
      const result = await checkTranscriptPath('\\\\crew-test-host.invalid\\share\\x.jsonl', root);
      expect(result).toEqual({ ok: false, reason: 'outside' }); // a lookup would have said "missing"
      expect(await checkTranscriptPath('//crew-test-host.invalid/share/x.jsonl', root)).toEqual({
        ok: false,
        reason: 'outside',
      });
    },
  );

  it('refuses a directory that is named like a transcript', async () => {
    const dir = join(root, 'proj', 'dir.jsonl');
    mkdirSync(dir);
    expect(await checkTranscriptPath(dir, root)).toEqual({ ok: false, reason: 'not_file' });
  });

  it('refuses a folder link inside projects/ that leads outside (symlink / junction escape)', async () => {
    const elsewhere = join(base, 'elsewhere');
    mkdirSync(elsewhere);
    writeFileSync(join(elsewhere, 'stolen.jsonl'), '{}\n');
    const link = join(root, 'link');
    symlinkSync(elsewhere, link, process.platform === 'win32' ? 'junction' : 'dir');
    expect(await checkTranscriptPath(join(link, 'stolen.jsonl'), root)).toEqual({
      ok: false,
      reason: 'outside',
    });
  });

  it('refuses a file link inside projects/ that leads outside', async (ctx) => {
    const outside = join(base, 'outside.jsonl');
    writeFileSync(outside, '{}\n');
    const link = join(root, 'proj', 'link.jsonl');
    try {
      symlinkSync(outside, link, 'file');
    } catch {
      ctx.skip(); // creating file symlinks needs a privilege on Windows
      return;
    }
    expect(await checkTranscriptPath(link, root)).toEqual({ ok: false, reason: 'outside' });
  });

  it('accepts a link that stays inside the root', async () => {
    const real = join(root, 'proj');
    const link = join(root, 'alias');
    symlinkSync(real, link, process.platform === 'win32' ? 'junction' : 'dir');
    expect((await checkTranscriptPath(join(link, 'session.jsonl'), root)).ok).toBe(true);
  });

  it('accepts a root that is itself reached through a link', async () => {
    const linkedRoot = join(base, 'rootlink');
    symlinkSync(root, linkedRoot, process.platform === 'win32' ? 'junction' : 'dir');
    expect((await checkTranscriptPath(file, linkedRoot)).ok).toBe(true);
    expect((await checkTranscriptPath(join(linkedRoot, 'proj', 'session.jsonl'), root)).ok).toBe(
      true,
    );
  });
});

describe('isInside', () => {
  it('is strict about the folder itself and about prefixes', () => {
    expect(isInside(join('a', 'b'), join('a', 'b', 'c'))).toBe(true);
    expect(isInside(join('a', 'b'), join('a', 'b'))).toBe(false);
    expect(isInside(join('a', 'b'), join('a', 'bc', 'c'))).toBe(false);
    expect(isInside(join('a', 'b'), join('a', 'c'))).toBe(false);
  });
});
