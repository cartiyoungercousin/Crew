import { describe, expect, it } from 'vitest';
import type { AgentEvent, AgentEventPayloads } from './events';
import type { Handoff } from './handoff';
import {
  NARRATION_WINDOW_MS,
  NarrationRateLimiter,
  diffHandoffs,
  narrateEvent,
  narrateHandoffReceived,
  narrateHandoffSent,
  speechText,
  type HandoffAnnounced,
} from './narration';

function event<K extends keyof AgentEventPayloads>(
  type: K,
  payload: AgentEventPayloads[K],
  extra: Partial<AgentEvent> = {},
): AgentEvent {
  return { seq: 1, agentId: 'a1', turnId: 't1', ts: 1, type, payload, ...extra } as AgentEvent;
}

const ctx = (taskTitle = '', filesWritten: string[] = []) => ({ taskTitle, filesWritten });

describe('done lines', () => {
  it('says how many files changed when files were written', () => {
    const line = narrateEvent(
      event('turn_end', { reason: 'done' }),
      ctx('Fix it', ['a.ts', 'b.ts']),
    );
    expect(line).toEqual({
      text: 'Done. I changed 2 files.',
      caption: 'Done. I changed 2 files.',
      urgent: false,
    });
  });

  it('uses the singular for one file', () => {
    expect(narrateEvent(event('turn_end', { reason: 'done' }), ctx('x', ['a.ts']))?.text).toBe(
      'Done. I changed 1 file.',
    );
  });

  it('otherwise says Finished: {taskTitle}.', () => {
    expect(
      narrateEvent(event('turn_end', { reason: 'done' }), ctx('Summarize the readme'))?.text,
    ).toBe('Finished: Summarize the readme.');
  });

  it('does not double the full stop or keep an ellipsis from a truncated title', () => {
    expect(narrateEvent(event('turn_end', { reason: 'done' }), ctx('Fix the bug.'))?.text).toBe(
      'Finished: Fix the bug.',
    );
    expect(
      narrateEvent(event('turn_end', { reason: 'done' }), ctx('A very long task…'))?.text,
    ).toBe('Finished: A very long task.');
  });

  it('falls back to Done. when there is no title', () => {
    expect(narrateEvent(event('turn_end', { reason: 'done' }), ctx(''))?.text).toBe('Done.');
  });

  it('says nothing when the turn ended any other way (errors speak through their own event)', () => {
    for (const reason of ['error', 'denied', 'stopped'] as const) {
      expect(narrateEvent(event('turn_end', { reason }), ctx('x', ['a'])), reason).toBeNull();
    }
  });
});

describe('needs approval lines (urgent)', () => {
  const request = (kind: AgentEventPayloads['tool_request']['kind'], target: string, tool = 'T') =>
    event('tool_request', {
      requestId: 'r',
      toolUseId: 'u',
      tool,
      kind,
      target,
      workspace: 'C:/w',
      alwaysAllowKey: null,
    });

  it('asks to run a command, with backticks only in the caption', () => {
    const line = narrateEvent(request('command', 'npm test'), ctx())!;
    expect(line.caption).toBe('Can I run `npm test`?');
    expect(line.text).toBe('Can I run npm test?');
    expect(line.urgent).toBe(true);
  });

  it('truncates long commands for both the caption and the speech', () => {
    const long = 'git commit -m ' + 'x'.repeat(200);
    const line = narrateEvent(request('command', long), ctx())!;
    expect(line.caption.length).toBeLessThan(80);
    expect(line.caption).toContain('…');
    expect(line.text).not.toContain('…');
    expect(line.text).not.toContain('`');
  });

  it('says I want to edit {file} with just the file name', () => {
    const line = narrateEvent(request('edit', 'C:/work/src/app.ts'), ctx())!;
    expect(line.text).toBe('I want to edit app.ts.');
    expect(line.urgent).toBe(true);
    expect(narrateEvent(request('edit', 'C:\\work\\src\\win.ts'), ctx())?.text).toBe(
      'I want to edit win.ts.',
    );
  });

  it('has sensible lines for the other tool kinds', () => {
    expect(narrateEvent(request('read', 'C:/w/notes.md'), ctx())?.text).toBe(
      'I want to read notes.md.',
    );
    expect(narrateEvent(request('web', 'https://example.com/a'), ctx())?.text).toBe(
      'Can I fetch example.com?',
    );
    expect(narrateEvent(request('other', '', 'Weird'), ctx())?.text).toBe(
      'I need your approval to use Weird.',
    );
  });
});

describe('error lines (urgent)', () => {
  it('names the command, the file, or just says it hit an error', () => {
    expect(narrateEvent(event('error', { message: 'x', command: 'npm run build' }), ctx())).toEqual(
      {
        text: 'Command failed: npm run build.',
        caption: 'Command failed: `npm run build`.',
        urgent: true,
      },
    );
    expect(narrateEvent(event('error', { message: 'x', file: 'C:/w/src/a.ts' }), ctx())?.text).toBe(
      'Hit an error in a.ts.',
    );
    expect(narrateEvent(event('error', { message: 'boom' }), ctx())).toMatchObject({
      text: 'I hit an error.',
      urgent: true,
    });
  });
});

describe('never narrates anything else', () => {
  it('stays silent for thinking, tools, files, messages, subagents and approvals answered', () => {
    const silent: AgentEvent[] = [
      event('turn_start', { userMessage: 'hi' }),
      event('thinking', {}),
      event('approval_resolved', { requestId: 'r', decision: 'allow_once' }),
      event('tool_start', { toolUseId: 'u', tool: 'Read', kind: 'read', target: 'a' }),
      event('tool_result', { toolUseId: 'u', ok: true }),
      event('file_read', { path: 'a' }),
      event('file_write', { path: 'a' }),
      event('subagent_start', { subagentId: 's', description: 'd' }),
      event('subagent_end', { subagentId: 's', ok: true }),
      event('message_delta', { text: 'x' }),
      event('message_done', { text: 'x' }),
    ];
    for (const e of silent) expect(narrateEvent(e, ctx('t', ['f'])), e.type).toBeNull();
  });
});

describe('speechText', () => {
  it('strips backticks and ellipsis marks and tidies spaces', () => {
    expect(speechText('Can I run `ls -la`?')).toBe('Can I run ls -la?');
    expect(speechText('Can I run `a b …`?')).toBe('Can I run a b?');
  });
});

describe('handoff lines', () => {
  it('has the two template lines', () => {
    expect(narrateHandoffSent('Writer').text).toBe('Sending this to Writer.');
    expect(narrateHandoffReceived('Scout').text).toBe('Got it from Scout.');
    expect(narrateHandoffSent('Writer').urgent).toBe(false);
  });
});

const handoff = (over: Partial<Handoff> = {}): Handoff => ({
  id: 'h1',
  kind: 'owner',
  from: 'a',
  to: 'b',
  title: 't',
  color: '#fff',
  status: 'carrying',
  createdAt: 1,
  toTray: false,
  ...over,
});

describe('diffHandoffs', () => {
  it('announces sent once, then received once (also when it waits in a tray first)', () => {
    const seen = new Map<string, HandoffAnnounced>();
    expect(diffHandoffs(seen, [handoff()]).map((t) => t.type)).toEqual(['sent']);
    expect(diffHandoffs(seen, [handoff()])).toEqual([]);
    expect(diffHandoffs(seen, [handoff({ status: 'queued' })]).map((t) => t.type)).toEqual([
      'received',
    ]);
    expect(diffHandoffs(seen, [handoff({ status: 'started' })])).toEqual([]);
  });

  it('a handoff first seen already arrived reports both, in order', () => {
    const seen = new Map<string, HandoffAnnounced>();
    expect(diffHandoffs(seen, [handoff({ status: 'started' })]).map((t) => t.type)).toEqual([
      'sent',
      'received',
    ]);
  });

  it('never announces cancelled or failed handoffs, or file deliveries', () => {
    const seen = new Map<string, HandoffAnnounced>();
    expect(diffHandoffs(seen, [handoff({ status: 'cancelled' })])).toEqual([]);
    expect(diffHandoffs(seen, [handoff({ id: 'f', status: 'failed' })])).toEqual([]);
    expect(diffHandoffs(seen, [handoff({ id: 'x', kind: 'file' })])).toEqual([]);
    expect(diffHandoffs(seen, [handoff({ id: 'x', kind: 'file', status: 'delivered' })])).toEqual(
      [],
    );
  });

  it('a cancelled handoff that was already announced as sent says no more', () => {
    const seen = new Map<string, HandoffAnnounced>();
    diffHandoffs(seen, [handoff()]);
    expect(diffHandoffs(seen, [handoff({ status: 'cancelled' })])).toEqual([]);
  });

  it('narrates workflow handoffs and forgets handoffs that left the list', () => {
    const seen = new Map<string, HandoffAnnounced>();
    expect(diffHandoffs(seen, [handoff({ kind: 'workflow' })]).map((t) => t.type)).toEqual([
      'sent',
    ]);
    diffHandoffs(seen, []);
    expect(seen.size).toBe(0);
  });
});

describe('NarrationRateLimiter', () => {
  const make = () => {
    let now = 1_000_000;
    const limiter = new NarrationRateLimiter(() => now);
    return { limiter, advance: (ms: number) => (now += ms) };
  };

  it('lets one non-urgent line per agent through per 20 seconds', () => {
    const { limiter, advance } = make();
    expect(limiter.allow('a', false)).toBe(true);
    advance(5000);
    expect(limiter.allow('a', false)).toBe(false);
    advance(NARRATION_WINDOW_MS - 5000 - 1);
    expect(limiter.allow('a', false)).toBe(false);
    advance(1);
    expect(limiter.allow('a', false)).toBe(true);
  });

  it('counts agents separately', () => {
    const { limiter } = make();
    expect(limiter.allow('a', false)).toBe(true);
    expect(limiter.allow('b', false)).toBe(true);
    expect(limiter.allow('a', false)).toBe(false);
  });

  it('urgent lines always pass and do not use up the window', () => {
    const { limiter, advance } = make();
    expect(limiter.allow('a', false)).toBe(true);
    advance(1000);
    expect(limiter.allow('a', true)).toBe(true);
    expect(limiter.allow('a', true)).toBe(true);
    expect(limiter.allow('a', false)).toBe(false); // the first non-urgent line still holds the window
    const fresh = make();
    expect(fresh.limiter.allow('z', true)).toBe(true);
    expect(fresh.limiter.allow('z', false)).toBe(true); // an urgent line first does not block a later one
  });

  it('a refused line does not restart the window', () => {
    const { limiter, advance } = make();
    limiter.allow('a', false);
    advance(15_000);
    expect(limiter.allow('a', false)).toBe(false);
    advance(5_000);
    expect(limiter.allow('a', false)).toBe(true);
  });
});
