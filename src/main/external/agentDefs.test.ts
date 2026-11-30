import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AgentDefinitions, parseFrontmatter } from './agentDefs';
import { folderLabel, pickSessionName, uniqueName } from './sessionName';

describe('parseFrontmatter', () => {
  it('reads name and description (plain, quoted, folded)', () => {
    expect(
      parseFrontmatter('---\nname: code-reviewer\ndescription: Reviews diffs\n---\nbody'),
    ).toEqual({
      name: 'code-reviewer',
      description: 'Reviews diffs',
    });
    expect(
      parseFrontmatter('---\nname: "qa"\ndescription: \'Runs the tests\'\ntools: Read\n---\n'),
    ).toEqual({
      name: 'qa',
      description: 'Runs the tests',
    });
    expect(
      parseFrontmatter(
        '---\r\nname: planner\r\ndescription: >\r\n  Plans the work\r\n  in steps.\r\n---\r\n',
      ),
    ).toEqual({
      name: 'planner',
      description: 'Plans the work in steps.',
    });
  });

  it('needs a name; a missing description is empty; long ones are cut', () => {
    expect(parseFrontmatter('---\ndescription: x\n---\n')).toBeNull();
    expect(parseFrontmatter('no frontmatter')).toBeNull();
    expect(parseFrontmatter('---\nname: a\n')).toBeNull(); // never closed
    expect(parseFrontmatter('---\nname: a\n---\n')).toEqual({ name: 'a', description: '' });
    expect(
      parseFrontmatter(`---\nname: a\ndescription: ${'w'.repeat(500)}\n---\n`)?.description.length,
    ).toBe(200);
  });
});

let project: string;
let config: string;
beforeEach(() => {
  const base = mkdtempSync(join(tmpdir(), 'crew-agents-'));
  project = join(base, 'proj');
  config = join(base, 'cfg');
  mkdirSync(join(project, '.claude', 'agents'), { recursive: true });
  mkdirSync(join(config, 'agents'), { recursive: true });
  mkdirSync(join(project, 'src', 'deep'), { recursive: true });
});
afterEach(() => rmSync(join(project, '..'), { recursive: true, force: true }));

describe('AgentDefinitions', () => {
  it("finds the project's definition of a subagent type, from the folder or one below it", async () => {
    writeFileSync(
      join(project, '.claude', 'agents', 'reviewer.md'),
      '---\nname: code-reviewer\ndescription: Reviews diffs for bugs\n---\nSECRET BODY the owner wrote',
    );
    const defs = new AgentDefinitions(config);
    expect(await defs.lookup(project, 'code-reviewer')).toEqual({
      name: 'code-reviewer',
      description: 'Reviews diffs for bugs',
    });
    expect(await defs.lookup(join(project, 'src', 'deep'), 'Code-Reviewer')).toMatchObject({
      name: 'code-reviewer',
    });
    expect(await defs.lookup(project, 'unknown')).toBeNull();
    expect(await defs.lookup(project, '')).toBeNull();
  });

  it("falls back to the owner's own definitions; the project's wins", async () => {
    writeFileSync(
      join(config, 'agents', 'a.md'),
      '---\nname: helper\ndescription: from home\n---\n',
    );
    writeFileSync(join(config, 'agents', 'b.md'), '---\nname: both\ndescription: from home\n---\n');
    writeFileSync(
      join(project, '.claude', 'agents', 'b.md'),
      '---\nname: both\ndescription: from project\n---\n',
    );
    const defs = new AgentDefinitions(config);
    expect((await defs.lookup(project, 'helper'))?.description).toBe('from home');
    expect((await defs.lookup(project, 'both'))?.description).toBe('from project');
  });

  it('picks up an edited file (cached by modified time) and survives junk', async () => {
    const file = join(project, '.claude', 'agents', 'x.md');
    writeFileSync(file, '---\nname: x\ndescription: one\n---\n');
    writeFileSync(join(project, '.claude', 'agents', 'junk.md'), '\u0000\u0001');
    writeFileSync(join(project, '.claude', 'agents', 'notes.txt'), '---\nname: nope\n---\n');
    const defs = new AgentDefinitions(config);
    expect((await defs.lookup(project, 'x'))?.description).toBe('one');
    writeFileSync(file, '---\nname: x\ndescription: two, longer\n---\n');
    const later = new Date(Date.now() + 5000);
    (await import('node:fs')).utimesSync(file, later, later);
    expect((await defs.lookup(project, 'x'))?.description).toBe('two, longer');
    expect(await defs.lookup(project, 'nope')).toBeNull();
  });
});

describe('pickSessionName', () => {
  const cwd = 'C:\\Users\\me\\proj';
  it('prefers the owner alias, then a title, then the CLI title, then the first prompt, then the folder', () => {
    const all = {
      alias: 'My name',
      customTitle: 'Custom',
      aiTitle: 'Generated',
      firstPrompt: 'Prompt',
      cwd,
    };
    expect(pickSessionName(all)).toEqual({ base: 'My name', source: 'alias' });
    expect(pickSessionName({ ...all, alias: null })).toEqual({ base: 'Custom', source: 'title' });
    expect(pickSessionName({ ...all, alias: '', customTitle: ' ' })).toEqual({
      base: 'Generated',
      source: 'title',
    });
    expect(pickSessionName({ cwd, firstPrompt: 'Fix the build' })).toEqual({
      base: 'Fix the build',
      source: 'prompt',
    });
    expect(pickSessionName({ cwd })).toEqual({ base: 'Terminal · proj', source: 'folder' });
    expect(pickSessionName({ cwd: '' }).base).toBe('Terminal · session');
  });

  it('keeps room for a " (2)" suffix inside the 40-character limit', () => {
    const { base } = pickSessionName({ cwd, customTitle: 'T'.repeat(100) });
    expect(base.length).toBeLessThanOrEqual(36);
    expect(`${base} (2)`.length).toBeLessThanOrEqual(40);
  });

  it('uniqueName numbers repeats without regard to case', () => {
    expect(uniqueName('Billing', [])).toBe('Billing');
    expect(uniqueName('Billing', ['billing'])).toBe('Billing (2)');
    expect(uniqueName('Billing', ['Billing', 'Billing (2)'])).toBe('Billing (3)');
  });

  it('folderLabel is the last part of either kind of path', () => {
    expect(folderLabel('C:\\a\\b\\')).toBe('b');
    expect(folderLabel('/a/b')).toBe('b');
    expect(folderLabel('')).toBe('');
  });
});
