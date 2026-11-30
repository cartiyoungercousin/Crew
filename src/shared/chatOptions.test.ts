import { describe, expect, it } from 'vitest';
import {
  choiceSummary,
  commandsFor,
  effectiveEffort,
  profileNeedsWarning,
  resolveSlash,
  slashMenu,
} from './chatOptions';
import { effortsFor, engineHasProfile, profileText, profilesFor } from './engines';

const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:[\]-]{0,63}$/;
const slash = (text: string, adapter: Parameters<typeof resolveSlash>[1] = 'claude-cli') =>
  resolveSlash(text, adapter, MODEL);

describe('what each engine offers', () => {
  it('Claude Code has five modes safest first, Codex and Gemini two', () => {
    expect(profilesFor('claude-cli')).toEqual(['read_only', 'plan', 'ask', 'accept_edits', 'auto']);
    expect(profilesFor('codex-cli')).toEqual(['read_only', 'ask']);
    expect(profilesFor('gemini-cli')).toEqual(['read_only', 'ask']);
    expect(engineHasProfile('codex-cli', 'plan')).toBe(false);
  });

  it('effort levels follow each CLI: Claude --effort, Codex model_reasoning_effort, Gemini none', () => {
    expect(effortsFor('claude-cli')).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
    expect(effortsFor('codex-cli')).toEqual(['minimal', 'low', 'medium', 'high', 'xhigh']);
    expect(effortsFor('gemini-cli')).toEqual([]);
    expect(effortsFor('mock')).toEqual([]);
    expect(effectiveEffort('claude-cli', 'minimal')).toBeNull();
    expect(effectiveEffort('codex-cli', 'minimal')).toBe('minimal');
  });

  it('a mode an engine lacks reads as read-only (that is how it runs)', () => {
    expect(profileText('codex-cli', 'auto').name).toBe('Read-only');
  });

  it('only Auto needs the one-time warning', () => {
    expect(profilesFor('claude-cli').filter(profileNeedsWarning)).toEqual(['auto']);
  });
});

describe('choiceSummary (the header line)', () => {
  it('names the model, the effort and the mode', () => {
    expect(
      choiceSummary({
        adapter: 'claude-cli',
        model: 'opus',
        effort: 'high',
        permissionProfile: 'plan',
      }),
    ).toEqual({ model: 'Latest Opus', effort: 'High', mode: 'Plan' });
    expect(choiceSummary({ adapter: 'gemini-cli', model: null, permissionProfile: 'ask' })).toEqual(
      { model: 'Default', effort: null, mode: 'Edit in its folder' },
    );
    expect(
      choiceSummary({ adapter: 'codex-cli', model: null, permissionProfile: 'read_only' }).effort,
    ).toBe('Default');
  });
});

describe('the slash menu', () => {
  it('opens on a bare "/" and filters by the typed word (aliases too)', () => {
    expect(slashMenu('/', 'claude-cli')?.map((c) => c.name)).toEqual([
      'clear',
      'model',
      'effort',
      'mode',
      'plan',
      'compact',
      'help',
    ]);
    expect(slashMenu('/c', 'claude-cli')?.map((c) => c.name)).toEqual(['clear', 'compact']);
    expect(slashMenu('/new', 'claude-cli')?.map((c) => c.name)).toEqual(['clear']);
    expect(slashMenu('/model x', 'claude-cli')).toBeNull();
    expect(slashMenu('hello', 'claude-cli')).toBeNull();
  });

  it('offers /compact only where the engine has it', () => {
    expect(commandsFor('codex-cli').map((c) => c.name)).not.toContain('compact');
    expect(commandsFor('claude-cli').map((c) => c.name)).toContain('compact');
  });
});

describe('resolveSlash', () => {
  it('plain text and paths are not commands', () => {
    expect(slash('hello')).toEqual({ kind: 'none' });
    expect(slash('/usr/bin is slow')).toEqual({ kind: 'none' });
    expect(slash('/ path')).toEqual({ kind: 'none' });
  });

  it('Crew-side commands', () => {
    expect(slash('/clear')).toEqual({ kind: 'new-session' });
    expect(slash('/new')).toEqual({ kind: 'new-session' });
    expect(slash('/help')).toEqual({ kind: 'help' });
    expect(slash('/plan')).toEqual({ kind: 'set-profile', profile: 'plan' });
    expect(slash('/model')).toEqual({ kind: 'pick', picker: 'model' });
    expect(slash('/model opus')).toEqual({ kind: 'set-model', model: 'opus' });
    expect(slash('/model default')).toEqual({ kind: 'set-model', model: null });
    expect(slash('/model --yolo').kind).toBe('error');
    expect(slash('/effort')).toEqual({ kind: 'pick', picker: 'effort' });
    expect(slash('/effort max')).toEqual({ kind: 'set-effort', effort: 'max' });
    expect(slash('/effort Extra high')).toEqual({ kind: 'set-effort', effort: 'xhigh' });
    expect(slash('/effort default')).toEqual({ kind: 'set-effort', effort: null });
    expect(slash('/effort minimal').kind).toBe('error'); // not a Claude Code level
    expect(slash('/mode accept-edits')).toEqual({ kind: 'set-profile', profile: 'accept_edits' });
    expect(slash('/mode Read only')).toEqual({ kind: 'set-profile', profile: 'read_only' });
    expect(slash('/mode auto')).toEqual({ kind: 'set-profile', profile: 'auto' });
    expect(slash('/mode bypass').kind).toBe('error');
  });

  it('engine commands and unknown commands are sent as typed (custom commands, skills)', () => {
    expect(slash('/compact keep the API notes')).toEqual({ kind: 'send' });
    expect(slash('/review-pr 12')).toEqual({ kind: 'send' });
  });

  it('other engines: their own mode words, no plan, no effort on Gemini, /compact explained', () => {
    expect(slash('/mode edit-in-its-folder', 'codex-cli')).toEqual({
      kind: 'set-profile',
      profile: 'ask',
    });
    expect(slash('/plan', 'codex-cli').kind).toBe('error');
    expect(slash('/mode plan', 'codex-cli').kind).toBe('error');
    expect(slash('/effort high', 'gemini-cli').kind).toBe('error');
    expect(slash('/effort minimal', 'codex-cli')).toEqual({
      kind: 'set-effort',
      effort: 'minimal',
    });
    expect(slash('/compact', 'codex-cli').kind).toBe('error');
  });
});
