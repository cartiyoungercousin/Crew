import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CREW_AND_CLAUDE_LINES,
  CREW_AND_CLAUDE_TITLE,
  nameList,
  quitPrompt,
  type QuitAgentFacts,
} from './quitGuard';
import { SETTING_DEFAULTS, validateSetting } from './settings';

const agent = (over: Partial<QuitAgentFacts> = {}): QuitAgentFacts => ({
  name: 'Scout',
  adapter: 'claude-cli',
  busy: false,
  approvals: 0,
  queued: 0,
  ...over,
});

describe('quitPrompt: ask only when quitting would stop something', () => {
  it('nothing running, waiting or queued: no question', () => {
    expect(quitPrompt([])).toBeNull();
    expect(quitPrompt([agent(), agent({ name: 'Nova', adapter: 'codex-cli' })])).toBeNull();
  });

  it('watched terminal sessions never count: closing Crew does not touch them', () => {
    expect(
      quitPrompt([agent({ adapter: 'external', busy: true, approvals: 2, queued: 1 })]),
    ).toBeNull();
  });

  it('one Claude Code agent mid-turn: its turn stops, the session keeps what was done', () => {
    expect(quitPrompt([agent({ busy: true })])).toEqual({
      title: 'Quit Crew?',
      message: 'Scout is working.',
      detail: ['Its turn stops now. What it has done so far stays in its Claude Code session.'],
    });
  });

  it('two Claude Code agents mid-turn', () => {
    const p = quitPrompt([
      agent({ busy: true }),
      agent({ name: 'Nova', busy: true }),
      agent({ name: 'Idle' }),
    ]);
    expect(p?.message).toBe('Scout and Nova are working.');
    expect(p?.detail).toEqual([
      'Their turns stop now. What they have done so far stays in their Claude Code sessions.',
    ]);
  });

  it('Codex or Gemini working: claims only what holds for every engine (files stay)', () => {
    const p = quitPrompt([
      agent({ busy: true }),
      agent({ name: 'Codey', adapter: 'codex-cli', busy: true }),
    ]);
    expect(p?.detail).toEqual(['Their turns stop now. Changes already made to files stay.']);
    expect(quitPrompt([agent({ name: 'Gem', adapter: 'gemini-cli', busy: true })])?.detail).toEqual(
      ['Its turn stops now. Changes already made to files stay.'],
    );
  });

  it('a practice agent only: no claim about sessions or files', () => {
    expect(quitPrompt([agent({ name: 'Pip', adapter: 'mock', busy: true })])?.detail).toEqual([
      'Its turn stops now.',
    ]);
  });

  it('waiting approvals are named: that step will not run', () => {
    const p = quitPrompt([agent({ busy: true, approvals: 1 })]);
    expect(p?.detail).toEqual([
      'Its turn stops now. What it has done so far stays in its Claude Code session.',
      "The step waiting for your approval won't run.",
    ]);
    expect(quitPrompt([agent({ busy: true, approvals: 2 })])?.detail[1]).toBe(
      "The 2 steps waiting for your approval won't run.",
    );
  });

  it('approvals with no busy flag still ask (a card can outlive the flag for a moment)', () => {
    expect(quitPrompt([agent({ approvals: 1 })])?.message).toBe(
      '1 request is waiting for your approval.',
    );
  });

  it('queued messages: kept in Crew, sent only after Resume', () => {
    expect(quitPrompt([agent({ queued: 1 })])).toEqual({
      title: 'Quit Crew?',
      message: '1 message is waiting in Crew.',
      detail: ["1 queued message won't be sent now. It stays in Crew until you press Resume."],
    });
    const p = quitPrompt([agent({ queued: 2 }), agent({ name: 'Nova', queued: 1 })]);
    expect(p?.message).toBe('3 messages are waiting in Crew.');
    expect(p?.detail).toEqual([
      "3 queued messages won't be sent now. They stay in Crew until you press Resume.",
    ]);
  });

  it('everything at once, in order: working, approvals, queue', () => {
    const p = quitPrompt([
      agent({ busy: true, approvals: 1, queued: 1 }),
      agent({ name: 'Term', adapter: 'external', busy: true, queued: 5 }),
    ]);
    expect(p).toEqual({
      title: 'Quit Crew?',
      message: 'Scout is working.',
      detail: [
        'Its turn stops now. What it has done so far stays in its Claude Code session.',
        "The step waiting for your approval won't run.",
        "1 queued message won't be sent now. It stays in Crew until you press Resume.",
      ],
    });
  });

  it('odd counts are not trusted: negative or fractional numbers do not invent a question', () => {
    expect(quitPrompt([agent({ approvals: -1, queued: 0.5 })])).toBeNull();
  });
});

describe('nameList', () => {
  it('reads like a sentence and stays short', () => {
    expect(nameList(['Scout'])).toBe('Scout');
    expect(nameList(['Scout', 'Nova'])).toBe('Scout and Nova');
    expect(nameList(['Scout', 'Nova', 'Pip'])).toBe('Scout, Nova and Pip');
    expect(nameList(['A', 'B', 'C', 'D', 'E'])).toBe('A, B and 3 others');
    expect(nameList(['  '])).toBe('An agent');
  });
});

describe('the "ask before quitting" setting', () => {
  it('is on by default and takes only true or false', () => {
    expect(SETTING_DEFAULTS['ui.confirmQuit']).toBe(true);
    expect(validateSetting('ui.confirmQuit', false).ok).toBe(true);
    expect(validateSetting('ui.confirmQuit', 'no').ok).toBe(false);
  });
});

describe('"Crew and the Claude app" note', () => {
  it('says the same facts, briefly: same session, one writer, what quitting does', () => {
    expect(CREW_AND_CLAUDE_TITLE).toBe('Crew and the Claude app');
    expect(CREW_AND_CLAUDE_LINES.length).toBeLessThanOrEqual(4);
    const all = CREW_AND_CLAUDE_LINES.join(' ');
    expect(all).toMatch(/nothing to sync/);
    expect(all).toMatch(/claude --resume/);
    expect(all).toMatch(/won’t write to it/);
    expect(all).toMatch(/Quitting Crew stops a running turn/);
    expect(all).toMatch(/Resume/);
    for (const line of CREW_AND_CLAUDE_LINES) expect(line.length).toBeLessThan(140);
    expect(all).not.toMatch(/Anthropic/);
  });
});

describe('main wiring (read from the source, nothing launched)', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const guardSource = readFileSync(join(here, '..', 'main', 'quitGuard.ts'), 'utf8');
  const index = readFileSync(join(here, '..', 'main', 'index.ts'), 'utf8');

  it('guards both ways out and never the computer shutting down', () => {
    expect(guardSource).toMatch(/app\.on\('before-quit', guard\)/);
    expect(guardSource).toMatch(/win\.on\('close', guard\)/);
    expect(guardSource).toMatch(/'query-session-end'/);
    expect(guardSource).toMatch(/'session-end'/);
    expect(guardSource).toMatch(/powerMonitor\.on\('shutdown'/);
  });

  it('is installed on the office window with the setting behind it', () => {
    expect(index).toMatch(/installQuitGuard\(\{\s*window: officeWindow/);
    expect(index).toMatch(/enabled: \(\) => settings\.getAll\(\)\['ui\.confirmQuit'\]/);
  });
});
