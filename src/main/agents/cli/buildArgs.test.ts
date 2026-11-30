import { describe, expect, it } from 'vitest';
import type { PermissionProfile } from '@shared/agent';
import { MODEL_PATTERN, buildArgs, profileUsesHook } from './buildArgs';

const cfg = (permissionProfile: PermissionProfile, model: string | null = null) => ({
  permissionProfile,
  model,
});

const SETTINGS = 'C:/tmp/crew-hook-a-t.json';
const opts = { hookSettingsPath: SETTINGS };

const after = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

// 'plan' is allowed only as the plan profile's mode, with read-only tools (checked below)
const FORBIDDEN = [
  'bypassPermissions',
  'acceptEdits',
  'auto',
  '--dangerously-skip-permissions',
  '--allow-dangerously-skip-permissions',
  '--allowedTools',
  '--allowed-tools',
  '--disallowedTools',
  '--add-dir',
  '--mcp-config',
  '--api-key',
  '--setting-sources',
  '--append-system-prompt',
  '--dangerously-load-development-channels',
];

describe('buildArgs: read_only', () => {
  const args = buildArgs(cfg('read_only'), null);

  it('is exactly the documented flag list (no hook, no settings file)', () => {
    expect(args).toEqual([
      '-p',
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
      '--permission-mode',
      'dontAsk',
      '--tools',
      'Read,Glob,Grep',
      '--restricted',
      '--strict-mcp-config',
    ]);
    expect(profileUsesHook('read_only')).toBe(false);
  });

  it('ignores a settings file if one is passed', () => {
    expect(buildArgs(cfg('read_only'), null, opts)).toEqual(args);
  });
});

describe('buildArgs: ask (the default profile)', () => {
  const args = buildArgs(cfg('ask'), null, opts);

  it('is exactly the documented flag list, with the per-run hook settings', () => {
    expect(args).toEqual([
      '-p',
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
      '--permission-mode',
      'default',
      '--tools',
      'Read,Glob,Grep,Write,Edit,NotebookEdit,Bash,PowerShell,WebFetch,WebSearch,Agent,TodoWrite',
      '--restricted',
      '--strict-mcp-config',
      '--settings',
      SETTINGS,
    ]);
    expect(profileUsesHook('ask')).toBe(true);
  });

  it('refuses to build without the hook settings (it would run with nothing asking)', () => {
    expect(() => buildArgs(cfg('ask'), null)).toThrow(/approval hook/);
    expect(() => buildArgs(cfg('ask'), null, { hookSettingsPath: '' })).toThrow();
  });

  it('still confines the agent and drops MCP servers', () => {
    expect(args).toContain('--restricted');
    expect(args).toContain('--strict-mcp-config');
  });
});

describe('buildArgs: model and session', () => {
  it('adds --model only when the config sets one', () => {
    expect(buildArgs(cfg('read_only'), null)).not.toContain('--model');
    const args = buildArgs(cfg('read_only', 'haiku'), null);
    expect(after(args, '--model')).toBe('haiku');
  });

  it('adds --resume only when a session exists', () => {
    expect(buildArgs(cfg('read_only'), null)).not.toContain('--resume');
    const args = buildArgs(cfg('read_only'), 'f1736fd5-12b9-48e2-8db0-00608536a30c');
    expect(after(args, '--resume')).toBe('f1736fd5-12b9-48e2-8db0-00608536a30c');
  });

  it('puts model and resume last, after every safety flag', () => {
    const args = buildArgs(cfg('ask', 'sonnet'), 'abc-123', opts);
    expect(args.slice(-4)).toEqual(['--model', 'sonnet', '--resume', 'abc-123']);
    expect(args.indexOf('--settings')).toBeLessThan(args.indexOf('--model'));
  });

  it('refuses model names or session ids that could be read as flags', () => {
    expect(() => buildArgs(cfg('read_only', '--dangerously-skip-permissions'), null)).toThrow();
    expect(() => buildArgs(cfg('read_only', 'haiku --foo'), null)).toThrow();
    expect(() => buildArgs(cfg('read_only', ''), null)).toThrow();
    expect(() => buildArgs(cfg('read_only'), '--bad')).toThrow();
    expect(() => buildArgs(cfg('read_only'), 'a b')).toThrow();
  });

  it('accepts alias and full model ids', () => {
    for (const m of ['haiku', 'sonnet', 'opus', 'fable', 'claude-haiku-5-5', 'sonnet[1m]']) {
      expect(MODEL_PATTERN.test(m)).toBe(true);
    }
  });
});

describe('buildArgs: plan, accept edits and auto', () => {
  it('plan is the CLI plan mode with only the read-only tools and no hook', () => {
    const args = buildArgs(cfg('plan'), null, opts);
    expect(after(args, '--permission-mode')).toBe('plan');
    expect(after(args, '--tools')).toBe('Read,Glob,Grep');
    expect(args).not.toContain('--settings');
    expect(profileUsesHook('plan')).toBe(false);
  });

  it('accept edits and auto are the ask command line: default mode, the hook, the same tools', () => {
    const ask = buildArgs(cfg('ask'), null, opts);
    for (const profile of ['accept_edits', 'auto'] as const) {
      expect(buildArgs(cfg(profile), null, opts)).toEqual(ask);
      expect(profileUsesHook(profile)).toBe(true);
      expect(() => buildArgs(cfg(profile), null)).toThrow(/approval hook/);
    }
  });
});

describe('buildArgs: effort', () => {
  it('adds --effort for a level Claude Code takes, after the safety flags', () => {
    const args = buildArgs({ ...cfg('ask', 'opus'), effort: 'high' }, null, opts);
    expect(after(args, '--effort')).toBe('high');
    expect(args.indexOf('--settings')).toBeLessThan(args.indexOf('--effort'));
    for (const level of ['low', 'medium', 'high', 'xhigh', 'max'] as const) {
      expect(after(buildArgs({ ...cfg('read_only'), effort: level }, null), '--effort')).toBe(
        level,
      );
    }
  });

  it('leaves the effort to the CLI when none is set or the level is not one of Claude Code’s', () => {
    expect(buildArgs(cfg('read_only'), null)).not.toContain('--effort');
    expect(buildArgs({ ...cfg('read_only'), effort: null }, null)).not.toContain('--effort');
    expect(buildArgs({ ...cfg('read_only'), effort: 'minimal' }, null)).not.toContain('--effort');
    expect(
      buildArgs({ ...cfg('read_only'), effort: '--x' as unknown as 'low' }, null),
    ).not.toContain('--effort');
  });
});

describe('buildArgs: dangerous flags can never appear', () => {
  const profiles: PermissionProfile[] = ['read_only', 'plan', 'ask', 'accept_edits', 'auto'];
  const models = [null, 'haiku', 'opus', 'claude-haiku-5-5'];
  const sessions = [null, 'f1736fd5-12b9-48e2-8db0-00608536a30c'];
  const efforts = [null, 'low', 'max'] as const;

  const everyCombination = profiles.flatMap((p) =>
    models.flatMap((m) =>
      sessions.flatMap((s) =>
        efforts.map((effort) => ({
          profile: p,
          args: buildArgs({ ...cfg(p, m), effort }, s, opts),
        })),
      ),
    ),
  );

  it('never contains a forbidden flag or permission mode', () => {
    for (const { args } of everyCombination) {
      for (const bad of FORBIDDEN) expect(args).not.toContain(bad);
      expect(args.join(' ')).not.toMatch(/dangerously|bypass|acceptEdits/i);
    }
  });

  it('only the hooked profiles get shell, web and subagent tools, and only together with the hook', () => {
    for (const { profile, args } of everyCombination) {
      const tools = after(args, '--tools') ?? '';
      expect(tools).not.toContain('mcp__');
      if (profile === 'read_only' || profile === 'plan') {
        expect(tools).toBe('Read,Glob,Grep');
        expect(args).not.toContain('--settings');
      } else {
        expect(tools).toMatch(/Bash/);
        expect(args).toContain('--settings'); // no hook, no shell
      }
    }
  });

  it('always has --restricted, --strict-mcp-config and a permission mode that does not auto-approve', () => {
    for (const { profile, args } of everyCombination) {
      expect(args).toContain('--restricted');
      expect(args).toContain('--strict-mcp-config');
      // plan mode only ever with the read-only tools (it can look, never act)
      if (profile === 'plan') expect(after(args, '--permission-mode')).toBe('plan');
      else expect(['dontAsk', 'default']).toContain(after(args, '--permission-mode'));
      expect(args[0]).toBe('-p');
    }
  });

  it('never puts the prompt in argv', () => {
    for (const { args } of everyCombination) expect(args).not.toContain('--');
  });

  it('a corrupt profile falls back to read-only', () => {
    const args = buildArgs(
      { permissionProfile: 'bypass' as unknown as PermissionProfile, model: null },
      null,
    );
    expect(after(args, '--permission-mode')).toBe('dontAsk');
    expect(after(args, '--tools')).toBe('Read,Glob,Grep');
    expect(profileUsesHook('bypass' as unknown as PermissionProfile)).toBe(false);
  });
});
