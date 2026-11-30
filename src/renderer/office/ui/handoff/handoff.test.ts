import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { AgentConfig, AgentState, ChatMessage } from '@shared/agent';
import { createAgentState } from '@shared/agentReducer';
import {
  COPY_RESUME_COMMAND,
  HANDOFF_ALREADY_AWAY,
  HANDOFF_BUSY,
  HANDOFF_NO_SESSION,
  OPEN_IN_CLAUDE,
  OPEN_IN_CLAUDE_APP,
  firstSendNote,
  firstSendNoteKey,
} from '@shared/sessionHandoff';
import { AgentContextMenu } from '../AgentContextMenu';
import { FirstSendNoteView, HandoffBar } from '../HandoffBar';
import {
  firstSendNoteSeen,
  markFirstSendNoteSeen,
  ownerSends,
  shouldShowFirstSendNote,
  type NoteStorage,
} from './firstSendNote';
import { HandoffMenuItems, handoffMenuItems } from './HandoffMenuItems';

// the context menu reads the agent list and two stores; give it one agent and nothing else
const menuAgents = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock('../../../shared/useAgents', () => ({ useAgents: () => menuAgents.list }));
vi.mock('../../../shared/useAppState', () => ({ useAppState: () => null }));

const FOLDER = 'C:\\Projects\\acme\\web-app';

function agent(
  adapter: AgentConfig['adapter'],
  options: { sent?: boolean; busy?: boolean; away?: boolean } = {},
): AgentState {
  const config: AgentConfig = {
    id: `a-${adapter}`,
    name: 'Ada',
    role: 'Builder',
    color: '#4f8cff',
    voice: null,
    voiceMuted: false,
    workspacePath: FOLDER,
    model: null,
    adapter,
    permissionProfile: 'ask',
  };
  const history: ChatMessage[] = options.sent
    ? [
        { id: 'm1', role: 'user', text: 'Hello', ts: 1 },
        { id: 'm2', role: 'assistant', text: 'Hi', ts: 2 },
      ]
    : [];
  const state = createAgentState(config, history);
  return {
    ...state,
    busy: options.busy === true,
    ...(options.away ? { away: true } : {}),
  };
}

const bar = (a: AgentState) => renderToStaticMarkup(createElement(HandoffBar, { agent: a }));
const text = (html: string) =>
  html
    .replace(/<span class="handoff-home-folder" data-wide="false">.*?<\/span>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#x27;/g, "'");

describe('HandoffBar: where this chat lives', () => {
  it('a Claude Code agent with a session: the line, Open in Claude and Copy resume command, the folder’s full path on hover', () => {
    const html = bar(agent('claude-cli', { sent: true }));
    expect(text(html)).toContain('Claude Code session “Ada” in acme/web-app');
    expect(html).toContain('data-testid="open-in-claude"');
    expect(html).toContain('data-testid="copy-resume-command"');
    expect(text(html)).toContain(OPEN_IN_CLAUDE);
    expect(html).toContain(`aria-label="${COPY_RESUME_COMMAND}"`);
    // the whole sentence with the full path is the line's tooltip; a narrow chat shows the folder's
    // own name
    expect(html).toContain(
      `data-tip="Claude Code session “Ada” in ${FOLDER}. Crew names the session`,
    );
    expect(html).toContain('<bdi dir="ltr">web-app</bdi>');
    expect(html).not.toContain('aria-disabled');
    expect(html).toContain('data-testid="about-claude-toggle"');
  });

  it('while a turn runs both actions look off and carry main’s refusal words', () => {
    const html = bar(agent('claude-cli', { sent: true, busy: true }));
    expect(html.match(/aria-disabled="true"/g)).toHaveLength(2);
    expect(html).toContain(`data-tip="${HANDOFF_BUSY}"`);
  });

  it('a brand-new agent: where its session starts, nothing to open', () => {
    const html = bar(agent('claude-cli'));
    expect(text(html)).toContain(`Starts a Claude Code session in acme/web-app when you send.`);
    expect(html).not.toContain('open-in-claude');
    expect(html).not.toContain('copy-resume-command');
    expect(html).not.toContain('about-claude-toggle');
  });

  it('with Claude: the line stays, with "With Claude" and Take back instead of Open', () => {
    const html = bar(agent('claude-cli', { sent: true, away: true }));
    expect(text(html)).toContain('Claude Code session “Ada” in acme/web-app');
    expect(html).toContain('data-testid="handoff-away"');
    expect(html).toContain('data-testid="handoff-take-back"');
    expect(html).not.toContain('open-in-claude');
  });

  it('Codex and Gemini: their own CLI and how to pick it up there, no Claude actions', () => {
    const codex = bar(agent('codex-cli', { sent: true }));
    expect(text(codex)).toContain('Codex session in acme/web-app');
    expect(text(codex)).toContain('codex resume');
    const gemini = bar(agent('gemini-cli', { sent: true }));
    expect(text(gemini)).toContain('Gemini CLI session in acme/web-app');
    expect(text(gemini)).toContain('gemini --list-sessions');
    for (const html of [codex, gemini]) {
      expect(text(html)).not.toMatch(/Claude/);
      expect(html).not.toContain('open-in-claude');
      expect(html).not.toContain('about-claude-toggle');
    }
  });

  it('the practice agent says its chat is kept in Crew; a terminal session gets no line', () => {
    expect(text(bar(agent('mock', { sent: true })))).toContain(
      'Practice agent: its chat is kept in Crew, not in Claude.',
    );
    expect(bar(agent('external', { sent: true }))).toBe('');
  });
});

describe('the one-time note after the first send', () => {
  it('reads as the owner asked, with Got it', () => {
    const note = firstSendNote(agent('claude-cli', { sent: true }))!;
    const html = renderToStaticMarkup(
      createElement(FirstSendNoteView, { note, onDone: () => undefined }),
    );
    expect(text(html)).toBe(
      `This chat is saved as a Claude Code session in ${FOLDER}. You can pick it up in Claude any time: Open in Claude.Got it`,
    );
    expect(html).toContain('role="status"');
  });

  it('shows once per engine, kept in the window’s own storage; storage that cannot be read never nags', () => {
    const map = new Map<string, string>();
    const store: NoteStorage = {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => void map.set(k, v),
    };
    expect(firstSendNoteSeen('claude-cli', store)).toBe(false);
    markFirstSendNoteSeen('claude-cli', store);
    expect(firstSendNoteSeen('claude-cli', store)).toBe(true);
    expect(map.has(firstSendNoteKey('claude-cli'))).toBe(true);
    expect(firstSendNoteSeen('codex-cli', store)).toBe(false);
    expect(firstSendNoteSeen('claude-cli', null)).toBe(true);
    const broken: NoteStorage = {
      getItem: () => {
        throw new Error('no');
      },
      setItem: () => {
        throw new Error('no');
      },
    };
    expect(firstSendNoteSeen('claude-cli', broken)).toBe(true);
    expect(() => markFirstSendNoteSeen('claude-cli', broken)).not.toThrow();
  });

  it('only for a send made while the chat is open, not history arriving, another agent or once seen', () => {
    const opened = { agentId: 'a', sends: 0, openedAt: 10_000 };
    expect(
      shouldShowFirstSendNote(opened, { agentId: 'a', sends: 1, latestTs: 12_000 }, true, false),
    ).toBe(true);
    // seen before, or the practice agent
    expect(
      shouldShowFirstSendNote(opened, { agentId: 'a', sends: 1, latestTs: 12_000 }, true, true),
    ).toBe(false);
    expect(
      shouldShowFirstSendNote(opened, { agentId: 'a', sends: 1, latestTs: 12_000 }, false, false),
    ).toBe(false);
    // no new send, another agent, or old history that arrived after the chat opened
    expect(
      shouldShowFirstSendNote(opened, { agentId: 'a', sends: 0, latestTs: 12_000 }, true, false),
    ).toBe(false);
    expect(
      shouldShowFirstSendNote(opened, { agentId: 'b', sends: 1, latestTs: 12_000 }, true, false),
    ).toBe(false);
    expect(
      shouldShowFirstSendNote(opened, { agentId: 'a', sends: 4, latestTs: 1_000 }, true, false),
    ).toBe(false);
  });

  it('counts the owner’s messages only', () => {
    expect(
      ownerSends([
        { role: 'user', ts: 5 },
        { role: 'assistant', ts: 9 },
        { role: 'system', ts: 11 },
        { role: 'user', ts: 7 },
      ]),
    ).toEqual({ sends: 2, latestTs: 7 });
  });
});

describe('the right-click menu: Open in Claude app and Copy resume command', () => {
  it('a Claude Code agent with a session gets both, ready', () => {
    expect(handoffMenuItems(agent('claude-cli', { sent: true }), true)).toEqual([
      { id: 'open-app', label: OPEN_IN_CLAUDE_APP, blockedBy: null },
      { id: 'copy-resume', label: COPY_RESUME_COMMAND, blockedBy: null },
    ]);
  });

  it('both are there but not offered while a turn runs, before the first turn or while it is with Claude', () => {
    const reasons = [
      [agent('claude-cli', { sent: true, busy: true }), HANDOFF_BUSY],
      [agent('claude-cli'), HANDOFF_NO_SESSION],
      [agent('claude-cli', { sent: true, away: true }), HANDOFF_ALREADY_AWAY],
    ] as const;
    for (const [a, reason] of reasons) {
      const items = handoffMenuItems(a, true);
      expect(items.map((i) => i.blockedBy)).toEqual([reason, reason]);
    }
  });

  it('the app item only while opening in the Claude app is switched on', () => {
    expect(handoffMenuItems(agent('claude-cli', { sent: true }), false).map((i) => i.id)).toEqual([
      'copy-resume',
    ]);
  });

  it('none for Codex, Gemini, the practice agent or a terminal session', () => {
    for (const adapter of ['codex-cli', 'gemini-cli', 'mock', 'external'] as const) {
      expect(handoffMenuItems(agent(adapter, { sent: true }), true)).toEqual([]);
      expect(
        renderToStaticMarkup(
          createElement(HandoffMenuItems, { agent: agent(adapter, { sent: true }) }),
        ),
      ).toBe('');
    }
  });

  it('the character’s menu shows them for a Claude Code agent, marked off while it works', () => {
    const draw = (a: AgentState) => {
      menuAgents.list = [a];
      return renderToStaticMarkup(
        createElement(AgentContextMenu, {
          target: { agentId: a.config.id, x: 0, y: 0 },
          onOpenChat: () => undefined,
          onClose: () => undefined,
        }),
      );
    };
    const idle = draw(agent('claude-cli', { sent: true }));
    expect(idle).toContain('data-testid="menu-copy-resume"');
    expect(idle).toContain('data-testid="menu-open-claude-app"');
    expect(idle).not.toContain('aria-disabled');
    const working = draw(agent('claude-cli', { sent: true, busy: true }));
    expect(working.match(/aria-disabled="true"/g)).toHaveLength(2);
    const codex = draw(agent('codex-cli', { sent: true }));
    expect(codex).not.toContain('menu-copy-resume');
  });
});
