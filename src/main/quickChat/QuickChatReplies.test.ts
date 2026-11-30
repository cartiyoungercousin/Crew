import { describe, expect, it } from 'vitest';
import type { AgentEvent, AgentEventPayloads, AgentEventType } from '@shared/events';
import type { QuickReply } from '@shared/quickChat';
import { FOLLOW_TTL_MS, QuickChatReplies } from './QuickChatReplies';

let seq = 0;
function ev<K extends AgentEventType>(
  agentId: string,
  type: K,
  payload: AgentEventPayloads[K],
  extra: { turnId?: string; parentId?: string; ts?: number } = {},
): AgentEvent {
  seq += 1;
  return {
    seq,
    agentId,
    turnId: extra.turnId ?? 't1',
    ts: extra.ts ?? 1000 + seq,
    type,
    payload,
    ...(extra.parentId ? { parentId: extra.parentId } : {}),
  } as AgentEvent;
}

function make(now = () => 1000) {
  const replies: QuickReply[] = [];
  const tracker = new QuickChatReplies((r) => replies.push(r), now);
  return { tracker, replies };
}

const start = (agentId: string, turnId = 't1') =>
  ev(agentId, 'turn_start', { userMessage: 'hi' }, { turnId });

describe('a reply to a message sent from the bar', () => {
  it('is the last message of the turn, delivered when the turn ends', () => {
    const { tracker, replies } = make();
    tracker.follow('a1', 'Nova');
    tracker.handleEvent(start('a1'));
    tracker.handleEvent(ev('a1', 'message_done', { text: 'First thought' }));
    tracker.handleEvent(ev('a1', 'message_done', { text: 'The tests all pass now.' }));
    expect(replies).toEqual([]);
    tracker.handleEvent(ev('a1', 'turn_end', { reason: 'done' }));
    expect(replies).toHaveLength(1);
    expect(replies[0]).toMatchObject({
      agentId: 'a1',
      agentName: 'Nova',
      kind: 'reply',
      text: 'The tests all pass now.',
    });
    expect(tracker.following).toEqual([]);
  });

  it('falls back to the streamed text when no message was completed', () => {
    const { tracker, replies } = make();
    tracker.follow('a1', 'Nova');
    tracker.handleEvent(start('a1'));
    tracker.handleEvent(ev('a1', 'message_delta', { text: 'Half ' }));
    tracker.handleEvent(ev('a1', 'message_delta', { text: 'a reply' }));
    tracker.handleEvent(ev('a1', 'turn_end', { reason: 'done' }));
    expect(replies[0]!.text).toBe('Half a reply');
  });

  it('says "Done." when the agent printed nothing', () => {
    const { tracker, replies } = make();
    tracker.follow('a1', 'Nova');
    tracker.handleEvent(start('a1'));
    tracker.handleEvent(ev('a1', 'turn_end', { reason: 'done' }));
    expect(replies[0]).toMatchObject({ kind: 'reply', text: 'Done.' });
  });

  it('shortens a long reply to a plain preview', () => {
    const { tracker, replies } = make();
    tracker.follow('a1', 'Nova');
    tracker.handleEvent(start('a1'));
    tracker.handleEvent(ev('a1', 'message_done', { text: '## Result\n' + 'word '.repeat(200) }));
    tracker.handleEvent(ev('a1', 'turn_end', { reason: 'done' }));
    expect(replies[0]!.text.length).toBeLessThanOrEqual(240);
    expect(replies[0]!.text.startsWith('Result word')).toBe(true);
  });

  it('is an error reply when the turn ends in an error', () => {
    const { tracker, replies } = make();
    tracker.follow('a1', 'Nova');
    tracker.handleEvent(start('a1'));
    tracker.handleEvent(ev('a1', 'error', { message: 'Claude Code needs a sign-in.' }));
    tracker.handleEvent(ev('a1', 'turn_end', { reason: 'error' }));
    expect(replies[0]).toMatchObject({ kind: 'error', text: 'Claude Code needs a sign-in.' });
  });

  it('says nothing when the owner stopped the turn or refused a request', () => {
    for (const reason of ['stopped', 'denied'] as const) {
      const { tracker, replies } = make();
      tracker.follow('a1', 'Nova');
      tracker.handleEvent(start('a1'));
      tracker.handleEvent(ev('a1', 'turn_end', { reason }));
      expect(replies, reason).toEqual([]);
      expect(tracker.following).toEqual([]);
    }
  });
});

describe('an agent that needs the owner mid-turn', () => {
  const request = (agentId: string, tool = 'Bash', target = 'npm test') =>
    ev(agentId, 'tool_request', {
      requestId: 'r1',
      toolUseId: 'u1',
      tool,
      kind: 'command',
      target,
      workspace: 'C:\\ws',
      alwaysAllowKey: null,
    });

  it('rings once, then still delivers the reply at the end', () => {
    const { tracker, replies } = make();
    tracker.follow('a1', 'Nova');
    tracker.handleEvent(start('a1'));
    tracker.handleEvent(request('a1'));
    tracker.handleEvent(request('a1', 'Edit', 'src/app.ts'));
    expect(replies).toHaveLength(1);
    expect(replies[0]).toMatchObject({ kind: 'needs_you', text: 'Wants to run: npm test' });
    tracker.handleEvent(ev('a1', 'message_done', { text: 'Ran them.' }));
    tracker.handleEvent(ev('a1', 'turn_end', { reason: 'done' }));
    expect(replies.map((r) => r.kind)).toEqual(['needs_you', 'reply']);
  });

  it('names the tool in plain words and cuts a long target', () => {
    const { tracker, replies } = make();
    tracker.follow('a1', 'Nova');
    tracker.handleEvent(start('a1'));
    tracker.handleEvent(request('a1', 'Edit', 'x'.repeat(300)));
    expect(replies[0]!.text.startsWith('Wants to edit: xxx')).toBe(true);
    expect(replies[0]!.text.length).toBeLessThanOrEqual(100);
  });
});

describe('what it ignores', () => {
  it('an agent nobody sent a message to from the bar', () => {
    const { tracker, replies } = make();
    tracker.handleEvent(start('a1'));
    tracker.handleEvent(ev('a1', 'message_done', { text: 'x' }));
    tracker.handleEvent(ev('a1', 'turn_end', { reason: 'done' }));
    expect(replies).toEqual([]);
  });

  it('a subagent’s talk', () => {
    const { tracker, replies } = make();
    tracker.follow('a1', 'Nova');
    tracker.handleEvent(start('a1'));
    tracker.handleEvent(ev('a1', 'message_done', { text: 'from a subagent' }, { parentId: 's1' }));
    tracker.handleEvent(ev('a1', 'turn_end', { reason: 'done' }, { parentId: 's1' }));
    expect(replies).toEqual([]);
    tracker.handleEvent(ev('a1', 'message_done', { text: 'the lead' }));
    tracker.handleEvent(ev('a1', 'turn_end', { reason: 'done' }));
    expect(replies.map((r) => r.text)).toEqual(['the lead']);
  });

  it('events before the turn starts, and another turn of the same agent', () => {
    const { tracker, replies } = make();
    tracker.follow('a1', 'Nova');
    tracker.handleEvent(ev('a1', 'turn_end', { reason: 'done' }, { turnId: 'old' }));
    expect(replies).toEqual([]);
    tracker.handleEvent(start('a1', 't2'));
    tracker.handleEvent(ev('a1', 'turn_end', { reason: 'done' }, { turnId: 'other' }));
    expect(replies).toEqual([]);
    tracker.handleEvent(ev('a1', 'message_done', { text: 'mine' }, { turnId: 't2' }));
    tracker.handleEvent(ev('a1', 'turn_end', { reason: 'done' }, { turnId: 't2' }));
    expect(replies.map((r) => r.text)).toEqual(['mine']);
  });

  it('a follow that was cancelled (the send failed)', () => {
    const { tracker, replies } = make();
    tracker.follow('a1', 'Nova');
    tracker.forget('a1');
    tracker.handleEvent(start('a1'));
    tracker.handleEvent(ev('a1', 'turn_end', { reason: 'done' }));
    expect(replies).toEqual([]);
  });

  it('keeps two agents apart', () => {
    const { tracker, replies } = make();
    tracker.follow('a1', 'Nova');
    tracker.follow('b1', 'Bolt');
    tracker.handleEvent(start('a1'));
    tracker.handleEvent(start('b1'));
    tracker.handleEvent(ev('b1', 'message_done', { text: 'B says hi' }));
    tracker.handleEvent(ev('a1', 'message_done', { text: 'A says hi' }));
    tracker.handleEvent(ev('b1', 'turn_end', { reason: 'done' }));
    tracker.handleEvent(ev('a1', 'turn_end', { reason: 'done' }));
    expect(replies.map((r) => `${r.agentName}: ${r.text}`)).toEqual([
      'Bolt: B says hi',
      'Nova: A says hi',
    ]);
  });

  it('forgets a follow that never saw a turn for an hour', () => {
    let clock = 0;
    const { tracker } = make(() => clock);
    tracker.follow('a1', 'Nova');
    clock = FOLLOW_TTL_MS + 1;
    tracker.follow('b1', 'Bolt');
    expect(tracker.following).toEqual(['b1']);
  });
});

describe('a send from the bar that failed', () => {
  it('after the bar was closed, the owner is told by a note that names the reason', () => {
    const { tracker, replies } = make();
    tracker.follow('a1', 'Nova');
    tracker.fail('a1', 'Nova is busy right now.');
    expect(replies).toHaveLength(1);
    expect(replies[0]).toMatchObject({ agentId: 'a1', agentName: 'Nova', kind: 'error' });
    expect(replies[0]!.text).toContain('not sent');
    expect(replies[0]!.text).toContain('Nova is busy right now.');
    expect(tracker.following).toEqual([]);
  });

  it('with the bar still open it only stops watching (the bar shows the reason itself)', () => {
    const { tracker, replies } = make();
    tracker.follow('a1', 'Nova');
    tracker.fail('a1', null);
    expect(replies).toEqual([]);
    expect(tracker.following).toEqual([]);
  });

  it('says nothing for an agent that is not being watched', () => {
    const { tracker, replies } = make();
    tracker.fail('zz', 'Something went wrong.');
    expect(replies).toEqual([]);
  });
});
