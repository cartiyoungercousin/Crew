import { describe, expect, it } from 'vitest';
import { SAFETY_ORDER } from './engines';
import {
  CLAUDE_APP_MODE_NAME,
  claudeAppModeNote,
  claudeModeForHandoff,
  inheritedProfileNote,
  profileFromClaudeMode,
} from './claudeModes';

describe('Claude app mode -> Crew profile', () => {
  const table: [string, string, boolean][] = [
    ['default', 'ask', true],
    ['manual', 'ask', true],
    ['acceptEdits', 'accept_edits', true],
    ['plan', 'plan', true],
    ['auto', 'auto', true],
    ['bypassPermissions', 'auto', false],
    ['dontAsk', 'read_only', false],
  ];
  it.each(table)('%s -> %s (exact: %s)', (mode, profile, exact) => {
    expect(profileFromClaudeMode(mode)).toMatchObject({ profile, exact });
  });

  it('never gives a more permissive profile than the mode had', () => {
    const rank = (p: string) => SAFETY_ORDER.indexOf(p as never);
    // what each mode may do, in Crew's order: bypass is above everything Crew has, dontAsk is below
    // ask
    expect(rank(profileFromClaudeMode('bypassPermissions')!.profile)).toBe(rank('auto'));
    expect(rank(profileFromClaudeMode('dontAsk')!.profile)).toBeLessThan(rank('ask'));
  });

  it('does not know a value it has never seen, so the engine default applies', () => {
    expect(profileFromClaudeMode('somethingNew')).toBeNull();
    expect(profileFromClaudeMode(undefined)).toBeNull();
    expect(profileFromClaudeMode(7)).toBeNull();
  });

  it('is case-tolerant', () => {
    expect(profileFromClaudeMode(' AcceptEdits ')?.profile).toBe('accept_edits');
  });

  it('says what it did in the chat', () => {
    expect(inheritedProfileNote(profileFromClaudeMode('auto')!, 'Auto')).toMatch(
      /^Kept Auto from the Claude app/,
    );
    expect(inheritedProfileNote(profileFromClaudeMode('bypassPermissions')!, 'Auto')).toMatch(
      /^Closest match to Bypass in the Claude app: Auto/,
    );
  });
});

describe('Crew profile -> Claude app', () => {
  it('names each profile the way the Claude app does', () => {
    expect(CLAUDE_APP_MODE_NAME.ask).toBe('Manual');
    expect(claudeAppModeNote('auto')).toBe('Called Auto in the Claude app.');
    expect(claudeAppModeNote('read_only')).toMatch(/no matching mode/);
  });

  it('hands the mode back; never a bypass', () => {
    expect(claudeModeForHandoff('auto')).toBe('auto');
    expect(claudeModeForHandoff('accept_edits')).toBe('acceptEdits');
    expect(claudeModeForHandoff('plan')).toBe('plan');
    expect(claudeModeForHandoff('ask')).toBeNull();
    expect(claudeModeForHandoff('read_only')).toBeNull();
    for (const p of SAFETY_ORDER) expect(claudeModeForHandoff(p)).not.toBe('bypassPermissions');
  });
});
