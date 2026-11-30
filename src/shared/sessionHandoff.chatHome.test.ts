// Where a Crew chat lives

import { describe, expect, it } from 'vitest';
import {
  HANDOFF_ALREADY_AWAY,
  HANDOFF_BUSY,
  HANDOFF_NO_SESSION,
  OPEN_IN_CLAUDE,
  chatHome,
  chatHomeText,
  firstSendNote,
  firstSendNoteKey,
  firstSendNoteText,
  handoffAvailability,
  resumeCommand,
  type ChatHomeAgent,
} from './sessionHandoff';

const FOLDER = 'C:\\Projects\\acme\\web-app';

function agent(adapter: string, over: Partial<ChatHomeAgent> = {}): ChatHomeAgent {
  return {
    config: { adapter, name: 'Ada', workspacePath: FOLDER },
    busy: false,
    turnCount: 0,
    messages: [],
    ...over,
  };
}
const started = { turnCount: 2, messages: [{ role: 'user' }, { role: 'assistant' }] };

describe('chatHome: the line at the top of the chat', () => {
  it('a Claude Code agent with a session: its session name and the short folder, with the full path kept for the tooltip', () => {
    const home = chatHome(agent('claude-cli', started))!;
    expect(chatHomeText(home)).toBe('Claude Code session “Ada” in acme/web-app');
    expect(chatHomeText(home, true)).toBe(`Claude Code session “Ada” in ${FOLDER}`);
    expect(home.fullPath).toBe(FOLDER);
    expect(home.folderName).toBe('web-app');
    expect(home.handoff).toBe(true);
    expect(home.hint).toBeNull();
  });

  it('the session name is the one Crew gives the session (one line, no control characters)', () => {
    const home = chatHome({
      ...agent('claude-cli', started),
      config: { adapter: 'claude-cli', name: '  Ada\n\tLovelace ', workspacePath: FOLDER },
    })!;
    expect(home.name).toBe('Ada Lovelace');
  });

  it('a brand-new Claude Code agent: where its session will start, and nothing to open yet', () => {
    const home = chatHome(agent('claude-cli'))!;
    expect(chatHomeText(home, true)).toBe(
      `Starts a Claude Code session in ${FOLDER} when you send.`,
    );
    expect(home.name).toBeNull();
    expect(home.handoff).toBe(false);
  });

  it('a session that is with Claude still says where it lives', () => {
    const home = chatHome(agent('claude-cli', { ...started, away: true }))!;
    expect(chatHomeText(home)).toBe('Claude Code session “Ada” in acme/web-app');
  });

  it('Codex says its own CLI, how to pick the session up there, and never claims a Claude session', () => {
    // the exact id: Codex's own resume list leaves out sessions another program started
    const resume = resumeCommand('codex-cli', 'win32', FOLDER, 'abc-1');
    expect(resume).toBe(`Set-Location -LiteralPath '${FOLDER}'; codex resume abc-1`);
    expect(resumeCommand('codex-cli', 'darwin', '/w/app', 'abc-1')).toBe(
      "cd '/w/app' && codex resume abc-1",
    );
    const codex = chatHome({ ...agent('codex-cli', started), chatSession: { resume: resume! } })!;
    expect(chatHomeText(codex)).toBe('Codex session in acme/web-app');
    expect(codex.resume).toBe(resume);
    expect(codex.hint).toContain('codex resume');
    expect(chatHome(agent('codex-cli', started))).toMatchObject({ resume: null, hint: null });
    expect(codex.handoff).toBe(false);
    expect(`${chatHomeText(codex)} ${codex.hint}`).not.toMatch(/Claude/);
    expect(chatHomeText(chatHome(agent('codex-cli'))!, true)).toBe(
      `Starts a Codex session in ${FOLDER} when you send.`,
    );
  });

  it('the practice agent says its chat is kept in Crew (it makes no session); nothing says lost or unsafe', () => {
    const home = chatHome(agent('mock', started))!;
    expect(chatHomeText(home)).toBe('Practice agent: its chat is kept in Crew, not in Claude.');
    expect(home.handoff).toBe(false);
    for (const adapter of ['claude-cli', 'codex-cli', 'mock']) {
      for (const state of [{}, started]) {
        const h = chatHome(agent(adapter, state))!;
        expect(`${chatHomeText(h, true)} ${h.hint ?? ''}`).not.toMatch(/lost|unsafe|delete/i);
      }
    }
  });

  it('nothing for a terminal session, a friend’s agent or a helper (no Crew chat of their own)', () => {
    expect(chatHome(agent('external', started))).toBeNull();
    const friend = agent('claude-cli', started);
    expect(
      chatHome({ ...friend, config: { ...friend.config, remote: { ownerId: 'x' } } }),
    ).toBeNull();
    expect(chatHome({ ...friend, config: { ...friend.config, helper: { of: 'y' } } })).toBeNull();
  });

  it('a folder with forward slashes or a trailing separator shortens the same way', () => {
    const home = chatHome({
      ...agent('claude-cli', started),
      config: { adapter: 'claude-cli', name: 'Ada', workspacePath: '/home/sam/code/api/' },
    })!;
    expect(home.folder).toBe('code/api');
  });
});

describe('firstSendNote: the one-time note after the first send', () => {
  it('Claude Code: saved as a Claude Code session in the folder, pick it up with Open in Claude', () => {
    const note = firstSendNote(agent('claude-cli', started))!;
    expect(firstSendNoteText(note)).toBe(
      `This chat is saved as a Claude Code session in ${FOLDER}. You can pick it up in Claude any time: ${OPEN_IN_CLAUDE}.`,
    );
    expect(note.command).toBe(false);
  });

  it('Codex names its own command, never Claude', () => {
    const codex = firstSendNote(agent('codex-cli', started))!;
    expect(firstSendNoteText(codex)).toBe(
      `This chat is saved as a Codex session in ${FOLDER}. You can pick it up in Codex any time: Copy resume command.`,
    );
    expect(codex.command).toBe(false);
  });

  it('none for the practice agent or a terminal session; one storage key per engine', () => {
    expect(firstSendNote(agent('mock', started))).toBeNull();
    expect(firstSendNote(agent('external', started))).toBeNull();
    expect(firstSendNoteKey('claude-cli')).toBe('crew.chatSavedNote.claude-cli');
    expect(firstSendNoteKey('codex-cli')).not.toBe(firstSendNoteKey('claude-cli'));
  });
});

describe('handoffAvailability: one writer per session', () => {
  it('ready for an idle Claude Code agent with a session', () => {
    expect(handoffAvailability(agent('claude-cli', started))).toEqual({ state: 'ready' });
  });

  it('not while a turn runs, before the first turn, or while the session is already with Claude (main’s words)', () => {
    expect(handoffAvailability(agent('claude-cli', { ...started, busy: true }))).toEqual({
      state: 'blocked',
      reason: HANDOFF_BUSY,
    });
    expect(handoffAvailability(agent('claude-cli'))).toEqual({
      state: 'blocked',
      reason: HANDOFF_NO_SESSION,
    });
    expect(handoffAvailability(agent('claude-cli', { ...started, away: true }))).toEqual({
      state: 'blocked',
      reason: HANDOFF_ALREADY_AWAY,
    });
  });

  it('never for Codex, the practice agent or a terminal session', () => {
    for (const adapter of ['codex-cli', 'mock', 'external']) {
      expect(handoffAvailability(agent(adapter, started))).toEqual({ state: 'none' });
    }
  });
});
