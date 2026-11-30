import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HELPER_TRANSCRIPT_MAX_ITEMS } from '@shared/helperAgents';
import { HelperTranscripts } from './helperTranscript';
import { HelperTranscriptParser } from './helperTranscriptParser';
import { encodeProjectDir } from './transcriptPath';

// A helper's own transcript is Claude Code's file, read-only

const j = (o: unknown) => JSON.stringify(o);
const side = { isSidechain: true };
const prompt = (text: string, uuid = 'u0') =>
  j({ ...side, uuid, type: 'user', message: { role: 'user', content: text } });
const say = (text: string, uuid: string) =>
  j({
    ...side,
    uuid,
    type: 'assistant',
    timestamp: '2026-11-24T10:00:00.000Z',
    message: { role: 'assistant', model: 'claude-fable-5', content: [{ type: 'text', text }] },
  });
const call = (id: string, name: string, input: Record<string, unknown>, uuid = `c-${id}`) =>
  j({
    ...side,
    uuid,
    type: 'assistant',
    message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] },
  });
const result = (id: string, text: string, isError = false, uuid = `r-${id}`) =>
  j({
    ...side,
    uuid,
    type: 'user',
    message: {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: id, content: text, is_error: isError }],
    },
  });

describe('HelperTranscriptParser', () => {
  it('reads the task, the words and the tool calls with their results, from sidechain lines', () => {
    const p = new HelperTranscriptParser('C:\\work\\app');
    p.push(
      [
        prompt('Map the office pipeline and report back'),
        say('Looking at the controller first.', 'a1'),
        call('t1', 'Read', { file_path: 'C:\\work\\app\\src\\Office.ts' }),
        result('t1', 'line 1\nline 2'),
        call('t2', 'Bash', { command: 'npm test' }),
        result('t2', 'Exit code 1\nFAIL x', true),
        call('t3', 'Grep', { pattern: 'syncSubagents' }),
        '',
      ].join('\n'),
    );
    const items = p.snapshot();
    expect(items.map((i) => [i.kind, i.tool ?? i.text, i.status ?? null])).toEqual([
      ['prompt', 'Map the office pipeline and report back', null],
      ['text', 'Looking at the controller first.', null],
      ['tool', 'Read', 'ok'],
      ['tool', 'Bash', 'error'],
      ['tool', 'Grep', 'running'],
    ]);
    expect(items[2]!.target).toBe('src\\Office.ts');
    expect(items[3]!.output).toContain('FAIL x');
    expect(items[1]!.ts).toBe(Date.parse('2026-11-24T10:00:00.000Z'));
    expect(p.model).toBe('claude-fable-5');
  });

  it('keeps a line that is still being written until its newline, ignores garbage and repeats', () => {
    const p = new HelperTranscriptParser('/w');
    const line = say('Half', 'h1');
    p.push(line.slice(0, 20));
    expect(p.snapshot()).toEqual([]);
    p.push(line.slice(20) + '\nnot json\n{"type":"assistant"\n' + line + '\n');
    expect(p.snapshot().map((i) => i.text)).toEqual(['Half']);
  });

  it('keeps only the newest entries and says older ones were left out', () => {
    const p = new HelperTranscriptParser('/w');
    const lines: string[] = [];
    for (let i = 0; i < HELPER_TRANSCRIPT_MAX_ITEMS + 20; i++) lines.push(say(`n${i}`, `x${i}`));
    p.push(lines.join('\n') + '\n');
    const items = p.snapshot();
    expect(items).toHaveLength(HELPER_TRANSCRIPT_MAX_ITEMS);
    expect(items.at(-1)!.text).toBe(`n${HELPER_TRANSCRIPT_MAX_ITEMS + 19}`);
    expect(p.truncated).toBe(true);
  });
});

describe('HelperTranscripts (reading a helper file)', () => {
  let config: string;
  let root: string;
  const cwd = 'C:\\work\\app';
  const session = 'sess-1';
  let subDir: string;

  beforeEach(() => {
    config = mkdtempSync(join(tmpdir(), 'crew-helper-'));
    root = join(config, 'projects');
    subDir = join(root, encodeProjectDir(cwd), session, 'subagents');
    mkdirSync(subDir, { recursive: true });
    writeFileSync(
      join(subDir, 'agent-a1.meta.json'),
      j({ agentType: 'Explore', description: 'Map it', toolUseId: 'toolu_A' }),
    );
    writeFileSync(
      join(subDir, 'agent-a1.jsonl'),
      [prompt('Map it'), say('On it.', 's1')].join('\n') + '\n',
    );
    writeFileSync(
      join(subDir, 'agent-b2.meta.json'),
      j({ agentType: 'general-purpose', toolUseId: 'toolu_B' }),
    );
    writeFileSync(join(subDir, 'agent-b2.jsonl'), prompt('Other') + '\n');
  });
  afterEach(() => rmSync(config, { recursive: true, force: true }));

  it("finds the helper's file by its Agent call id and reads it", async () => {
    const reader = new HelperTranscripts(root);
    const t = await reader.read({ sessionId: session, cwd, helperId: 'toolu_A' });
    expect(t.found).toBe(true);
    expect(t.items.map((i) => i.text)).toEqual(['Map it', 'On it.']);
    expect(t.truncated).toBe(false);
    expect(t.updatedAt).toBeGreaterThan(0);
    const other = await reader.read({ sessionId: session, cwd, helperId: 'toolu_B' });
    expect(other.items.map((i) => i.text)).toEqual(['Other']);
  });

  it('reads only what was appended since the last time', async () => {
    const reader = new HelperTranscripts(root);
    const src = { sessionId: session, cwd, helperId: 'toolu_A' };
    await reader.read(src);
    appendFileSync(
      join(subDir, 'agent-a1.jsonl'),
      call('t9', 'Read', { file_path: 'x.ts' }) + '\n',
    );
    const t = await reader.read(src);
    expect(t.items.map((i) => i.tool ?? i.text)).toEqual(['Map it', 'On it.', 'Read']);
    expect(t.items[2]!.status).toBe('running');
    appendFileSync(join(subDir, 'agent-a1.jsonl'), result('t9', 'ok') + '\n');
    expect((await reader.read(src)).items[2]!.status).toBe('ok');
  });

  it('lists the background commands the helper itself has running', async () => {
    const reader = new HelperTranscripts(root);
    appendFileSync(
      join(subDir, 'agent-a1.jsonl'),
      [
        call('bg1', 'Bash', {
          command: 'npm run build',
          description: 'Build in the background',
          run_in_background: true,
        }),
        result(
          'bg1',
          'Command running in background with ID: bgx1. Output is being written to: x.',
        ),
      ].join('\n') + '\n',
    );
    const t = await reader.read({ sessionId: session, cwd, helperId: 'toolu_A' });
    expect(t.background.map((b) => b.description)).toEqual(['Build in the background']);
  });

  it('finds the session folder when the encoded working folder does not match (a shortened name)', async () => {
    const reader = new HelperTranscripts(root);
    const t = await reader.read({ sessionId: session, cwd: 'D:\\elsewhere', helperId: 'toolu_A' });
    expect(t.found).toBe(true);
  });

  it('says not found for an unknown helper or session, and never throws', async () => {
    const reader = new HelperTranscripts(root);
    expect((await reader.read({ sessionId: session, cwd, helperId: 'toolu_Z' })).found).toBe(false);
    expect((await reader.read({ sessionId: 'nope', cwd, helperId: 'toolu_A' })).found).toBe(false);
    expect(
      (
        await new HelperTranscripts(join(config, 'missing')).read({
          sessionId: session,
          cwd,
          helperId: 'toolu_A',
        })
      ).found,
    ).toBe(false);
  });
});
