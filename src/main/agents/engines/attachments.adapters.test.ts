// Attached files, adapter by adapter

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentConfig } from '@shared/agent';
import { ATTACHMENTS_DIR, withAttachmentTrailer, type AttachmentRef } from '@shared/attachments';
import type { RawAgentEvent } from '@shared/events';
import { ClaudeCodeCLIAdapter } from '../cli/ClaudeCodeCLIAdapter';
import { createFakeSpawn } from '../cli/fakeCli';
import { EngineCliAdapter } from './EngineCliAdapter';
import { CODEX_FORBIDDEN_ARGS, buildCodexArgs } from './codex';

let workspace: string;
beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), 'crew-adapter-attach-'));
  mkdirSync(join(workspace, 'src'), { recursive: true });
  mkdirSync(join(workspace, ATTACHMENTS_DIR, 'b1'), { recursive: true });
  writeFileSync(join(workspace, 'src', 'app.ts'), 'export {}\n');
  writeFileSync(join(workspace, ATTACHMENTS_DIR, 'b1', 'shot.png'), 'png');
  writeFileSync(join(workspace, ATTACHMENTS_DIR, 'b1', 'two.jpg'), 'jpg');
});
afterEach(() => {
  rmSync(workspace, { recursive: true, force: true });
});

const refs: AttachmentRef[] = [
  { rel: 'src/app.ts', name: 'app.ts', size: 10, image: false },
  { rel: `${ATTACHMENTS_DIR}/b1/shot.png`, name: 'shot.png', size: 3, image: true },
  { rel: `${ATTACHMENTS_DIR}/b1/two.jpg`, name: 'two.jpg', size: 3, image: true },
];
const message = () => withAttachmentTrailer('what is in these?', refs);

const config = (adapter: AgentConfig['adapter']): AgentConfig => ({
  id: 'a1',
  name: 'Coder',
  role: 'Codes',
  color: '#7cc9a2',
  voice: null,
  voiceMuted: false,
  workspacePath: workspace,
  model: null,
  adapter,
  permissionProfile: 'read_only',
});

function engineRig(engine: 'codex-cli' | 'gemini-cli', session: string | null = null) {
  const fake = createFakeSpawn();
  const adapter = new EngineCliAdapter(config(engine), () => undefined, engine, {
    getLaunch: () => ({ command: 'engine.exe', prefixArgs: [], path: 'C:\\x\\engine.cmd' }),
    getSessionId: () => session,
    onSessionId: () => undefined,
    clearSessionId: () => undefined,
    spawn: fake.spawn,
    killTree: () => undefined,
    ensureDir: () => undefined,
  });
  return { fake, adapter };
}

describe('Codex: pictures go as --image flags, everything is named in the prompt', () => {
  it('starts codex with one --image=<file> per picture, ahead of --sandbox, and the prompt on stdin', () => {
    const r = engineRig('codex-cli');
    r.adapter.send({ turnId: 't1', text: message() });
    const call = r.fake.calls[0]!;
    const images = call.args.filter((a) => a.startsWith('--image='));
    expect(images).toEqual([
      `--image=${join(workspace, ATTACHMENTS_DIR, 'b1', 'shot.png')}`,
      `--image=${join(workspace, ATTACHMENTS_DIR, 'b1', 'two.jpg')}`,
    ]);
    // the flag's value is attached
    const last = call.args.lastIndexOf(images.at(-1)!);
    expect(call.args[last + 1]).toBe('--sandbox');
    expect(call.args.at(-1)).toBe('-');
    expect(call.args.some((a) => a === '-i' || a === '--image')).toBe(false);
    const stdin = call.child.stdinText();
    expect(stdin.startsWith('what is in these?')).toBe(true);
    expect(stdin).toContain('\nsrc/app.ts\n');
    expect(stdin).toContain(
      `${ATTACHMENTS_DIR}/b1/shot.png (also attached to this message as an image)`,
    );
    expect(stdin).not.toContain('Attached files:');
  });

  it('puts the pictures in front of `resume <id>` on a later turn', () => {
    const r = engineRig('codex-cli', '0199a213-81c0-7800-8aa1-bbab2a035a53');
    r.adapter.send({ turnId: 't2', text: message() });
    const args = r.fake.calls[0]!.args;
    const resume = args.indexOf('resume');
    expect(resume).toBeGreaterThan(args.findIndex((a) => a.startsWith('--image=')));
    expect(args.slice(resume)).toEqual(['resume', '0199a213-81c0-7800-8aa1-bbab2a035a53', '-']);
  });

  it('adds no flag when there is no picture, and the arguments are exactly what they were', () => {
    const r = engineRig('codex-cli');
    r.adapter.send({
      turnId: 't3',
      text: withAttachmentTrailer('read it', [refs[0]!]),
    });
    expect(r.fake.calls[0]!.args).toEqual(buildCodexArgs(config('codex-cli'), null));
    const plain = engineRig('codex-cli');
    plain.adapter.send({ turnId: 't4', text: 'no files' });
    expect(plain.fake.calls[0]!.args).toEqual(buildCodexArgs(config('codex-cli'), null));
    expect(plain.fake.calls[0]!.child.stdinText()).toBe('no files');
  });

  it('keeps every flag Crew must never pass out of the arguments', () => {
    const args = buildCodexArgs(config('codex-cli'), null, ['C:\\w\\a.png']).join(' ');
    for (const forbidden of CODEX_FORBIDDEN_ARGS) expect(args).not.toContain(forbidden);
    expect(buildCodexArgs(config('codex-cli'), null, ['C:\\w\\a.png'])).toEqual([
      'exec',
      '--json',
      '--skip-git-repo-check',
      '--image=C:\\w\\a.png',
      '--sandbox',
      'read-only',
      '-',
    ]);
  });
});

describe('Gemini: @path for files in place, the plain path for the git-ignored copies', () => {
  it('adds no argument and writes the references into the prompt on stdin', () => {
    const r = engineRig('gemini-cli');
    r.adapter.send({ turnId: 't1', text: message() });
    const call = r.fake.calls[0]!;
    expect(call.args).toEqual(['--output-format', 'stream-json', '--approval-mode', 'default']);
    const stdin = call.child.stdinText();
    expect(stdin).toContain('\n@src/app.ts\n');
    expect(stdin).toContain(`\n${ATTACHMENTS_DIR}/b1/shot.png\n`);
    expect(stdin).not.toContain(`@${ATTACHMENTS_DIR}`);
  });
});

describe('Claude Code: @path references on stdin, the arguments untouched', () => {
  it('writes the references as @path and passes no extra flag', () => {
    const fake = createFakeSpawn();
    const events: RawAgentEvent[] = [];
    const adapter = new ClaudeCodeCLIAdapter(config('claude-cli'), (e) => events.push(e), {
      getCliPath: () => 'C:\\bin\\claude.exe',
      getSessionId: () => null,
      onSessionId: () => undefined,
      clearSessionId: () => undefined,
      spawn: fake.spawn,
      killTree: () => undefined,
      ensureDir: () => undefined,
    });
    adapter.send({ turnId: 't1', text: message() });
    const call = fake.calls[0]!;
    expect(call.args.some((a) => a.includes('attach') || a.includes('image'))).toBe(false);
    const stdin = call.child.stdinText();
    expect(stdin.startsWith('what is in these?\n\nThe owner attached these files')).toBe(true);
    expect(stdin).toContain('\n@src/app.ts\n');
    expect(stdin).toContain(`\n@${ATTACHMENTS_DIR}/b1/shot.png\n`);
    expect(stdin).toContain(`\n@${ATTACHMENTS_DIR}/b1/two.jpg`);

    const plain = createFakeSpawn();
    const second = new ClaudeCodeCLIAdapter(config('claude-cli'), () => undefined, {
      getCliPath: () => 'C:\\bin\\claude.exe',
      getSessionId: () => null,
      onSessionId: () => undefined,
      clearSessionId: () => undefined,
      spawn: plain.spawn,
      killTree: () => undefined,
      ensureDir: () => undefined,
    });
    second.send({ turnId: 't2', text: 'no files here' });
    expect(plain.calls[0]!.child.stdinText()).toBe('no files here');
  });
});
