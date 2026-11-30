import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildArgs } from '../agents/cli/buildArgs';
import { continuedName } from './sessionName';
import { modeFromTranscriptText, parseRecordSettings, readInheritedSettings } from './sessionMode';

const j = (o: unknown) => JSON.stringify(o);
let base: string;
let sessions: string;

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'crew-mode-')));
  sessions = join(base, 'claude-code-sessions');
  mkdirSync(join(sessions, 'acct-1', 'org-1'), { recursive: true });
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

function record(name: string, body: Record<string, unknown>): void {
  writeFileSync(join(sessions, 'acct-1', 'org-1', name), j(body));
}

describe('reading the mode from the Claude app record', () => {
  it('takes mode, model and effort of the record that names the session', async () => {
    record('local_aaa.json', { cliSessionId: 's-other', permissionMode: 'plan' });
    record('local_bbb.json', {
      cliSessionId: 's-1',
      permissionMode: 'auto',
      model: 'claude-opus-5-5',
      effort: 'high',
    });
    const got = await readInheritedSettings({
      sessionId: 's-1',
      transcript: null,
      desktopSessions: [sessions],
    });
    expect(got.profile).toMatchObject({ profile: 'auto', exact: true });
    expect(got.model).toBe('claude-opus-5-5');
    expect(got.effort).toBe('high');
  });

  it('ignores a model or effort that is not a safe value', () => {
    const r = parseRecordSettings(
      j({
        cliSessionId: 's',
        model: '--dangerous',
        effort: 'ludicrous',
        permissionMode: 'default',
      }),
      'local_x.json',
    );
    expect(r).toMatchObject({ sessionId: 's', model: null, effort: null });
    expect(r?.profile?.profile).toBe('ask');
  });

  it('falls back to the record file name when there is no cliSessionId', () => {
    expect(parseRecordSettings(j({ permissionMode: 'plan' }), 'local_abc-1.json')?.sessionId).toBe(
      'abc-1',
    );
  });

  it('returns nothing for a broken record', () => {
    expect(parseRecordSettings('not json', 'local_x.json')).toBeNull();
  });
});

describe('reading the mode from the transcript', () => {
  it('takes the newest permissionMode', () => {
    const text = [
      j({ type: 'permission-mode', permissionMode: 'default' }),
      j({ type: 'user', permissionMode: 'acceptEdits', message: { content: 'hi' } }),
      j({ type: 'assistant', message: { content: [] } }),
    ].join('\n');
    expect(modeFromTranscriptText(text)).toBe('acceptEdits');
    expect(modeFromTranscriptText(j({ type: 'user' }))).toBeNull();
  });

  it('is used when the app has no record, and the record wins when it has one', async () => {
    const file = join(base, 't.jsonl');
    writeFileSync(file, [j({ type: 'permission-mode', permissionMode: 'acceptEdits' })].join('\n'));
    const fromFile = await readInheritedSettings({
      sessionId: 's-2',
      transcript: file,
      desktopSessions: [sessions],
    });
    expect(fromFile.profile?.profile).toBe('accept_edits');
    record('local_c.json', { cliSessionId: 's-2', permissionMode: 'auto' });
    const both = await readInheritedSettings({
      sessionId: 's-2',
      transcript: file,
      desktopSessions: [sessions],
    });
    expect(both.profile?.profile).toBe('auto');
  });

  it('finds nothing without either, so the engine default applies', async () => {
    const got = await readInheritedSettings({
      sessionId: 'none',
      transcript: join(base, 'missing.jsonl'),
      desktopSessions: [join(base, 'nowhere')],
    });
    expect(got).toEqual({ profile: null, model: null, effort: null });
  });
});

describe('names', () => {
  it('continuing the same session keeps its title exactly', () => {
    expect(continuedName('Mac crew app testing', false, ['Mac crew app testing'])).toBe(
      'Mac crew app testing',
    );
  });

  it('a copy is "<title> (Crew copy)", and a second copy is numbered', () => {
    expect(continuedName('Mac crew app testing', true, ['Mac crew app testing'])).toBe(
      'Mac crew app testing (Crew copy)',
    );
    const second = continuedName('Mac crew app testing', true, [
      'Mac crew app testing (Crew copy)',
    ]);
    expect(second).toBe('Mac crew app testing (Crew copy) (2)');
  });

  it('stays within the name limit', () => {
    const long = 'x'.repeat(80);
    expect(continuedName(long, false)).toHaveLength(40);
    const copy = continuedName(long, true);
    expect(copy).toHaveLength(40);
    expect(copy.endsWith(' (Crew copy)')).toBe(true);
    expect(continuedName(long, true, [copy]).length).toBeLessThanOrEqual(40);
  });
});

describe('a continued session on the command line', () => {
  const cfg = (permissionProfile: 'ask' | 'auto' | 'accept_edits' | 'plan' | 'read_only') =>
    ({ model: null, effort: null, permissionProfile }) as const;
  const at = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

  it('keeps the Crew hook in front of every allowed step: the CLI is never given auto, acceptEdits or bypass', () => {
    for (const p of ['ask', 'auto', 'accept_edits', 'plan', 'read_only'] as const) {
      const args = buildArgs(cfg(p), 's1', { hookSettingsPath: 'h.json' });
      expect(['default', 'plan', 'dontAsk']).toContain(at(args, '--permission-mode'));
      expect(args).not.toContain('--dangerously-skip-permissions');
    }
    expect(buildArgs(cfg('auto'), 's1', { hookSettingsPath: 'h.json' })).toContain('--settings');
  });

  it('does not pass a name for the same session, and passes "(Crew copy)" for a copy', () => {
    const same = buildArgs(cfg('auto'), 's1', { hookSettingsPath: 'h.json', name: 'Mac crew' });
    expect(same).not.toContain('--name');
    const copy = buildArgs(cfg('auto'), 's1', {
      hookSettingsPath: 'h.json',
      forkSession: true,
      name: continuedName('Mac crew', true),
    });
    expect(at(copy, '--name')).toBe('Mac crew (Crew copy)');
    expect(copy).toContain('--fork-session');
  });
});
