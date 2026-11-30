import { describe, expect, it } from 'vitest';
import type { AgentEvent, AgentEventPayloads, AgentEventType } from './events';
import { TIMELINE_CAPACITY, TimelineLog, agoText } from './timeline';

let seq = 0;
function ev<K extends AgentEventType>(
  type: K,
  payload: AgentEventPayloads[K],
  extra: { agentId?: string; parentId?: string; ts?: number } = {},
): AgentEvent {
  return {
    seq: ++seq,
    agentId: extra.agentId ?? 'a',
    turnId: 't1',
    ts: extra.ts ?? seq * 1000,
    type,
    payload,
    ...(extra.parentId ? { parentId: extra.parentId } : {}),
  } as AgentEvent;
}

describe('timeline lines are templates filled from the event', () => {
  it('describes a turn from its start to its end', () => {
    const log = new TimelineLog();
    expect(
      log.push(ev('turn_start', { userMessage: 'Fix the login bug\nand the logout' }))?.text,
    ).toBe('Started: Fix the login bug');
    expect(log.push(ev('file_write', { path: 'C:\\w\\src\\app.ts' }))?.text).toBe('Changed app.ts');
    expect(
      log.push(ev('test_result', { toolUseId: 'x', command: 'npm test', passed: false })),
    ).toMatchObject({
      text: 'Tests failed: npm test',
      tone: 'bad',
      kind: 'test',
    });
    expect(log.push(ev('turn_end', { reason: 'done' }))).toMatchObject({
      text: 'Finished the turn',
      tone: 'good',
    });
  });

  it('remembers what a request asked so the answer can say what was allowed', () => {
    const log = new TimelineLog();
    const asked = log.push(
      ev('tool_request', {
        requestId: 'r1',
        toolUseId: 't',
        tool: 'Edit',
        kind: 'edit',
        target: 'C:/w/src/app.ts',
        workspace: 'C:/w',
        alwaysAllowKey: 'Edit',
      }),
    );
    expect(asked?.text).toBe('Asked: Edit app.ts');
    expect(
      log.push(ev('approval_resolved', { requestId: 'r1', decision: 'allow_once' }))?.text,
    ).toBe('You allowed: Edit app.ts');
    expect(log.push(ev('approval_resolved', { requestId: 'gone', decision: 'deny' }))?.text).toBe(
      'You denied',
    );
  });

  it('logs a guard block with the rule reason', () => {
    const log = new TimelineLog();
    const entry = log.push(
      ev('guard_block', {
        ruleId: 'builtin:git-push',
        reason: 'git push is blocked by your guard rules.',
        tool: 'Bash',
        target: 'git push',
      }),
    );
    expect(entry).toMatchObject({ kind: 'guard', tone: 'warn' });
    expect(entry?.text).toBe('The guard stepped in: git push is blocked by your guard rules.');
  });

  it('keeps noisy events out and subagent chatter too', () => {
    const log = new TimelineLog();
    expect(log.push(ev('thinking', {}))).toBeNull();
    expect(log.push(ev('message_delta', { text: 'hi' }))).toBeNull();
    expect(log.push(ev('context_usage', { used: 1, window: 2 }))).toBeNull();
    expect(log.push(ev('tool_start', { toolUseId: 'r', tool: 'Read', kind: 'read' }))).toBeNull();
    expect(log.push(ev('file_write', { path: 'x.ts' }, { parentId: 'sub' }))).toBeNull();
    expect(
      log.push(
        ev(
          'subagent_start',
          { subagentId: 's', description: 'Research licensing' },
          { parentId: 's' },
        ),
      )?.text,
    ).toBe('Helper started: Research licensing');
    expect(
      log.push(
        ev('tool_start', {
          toolUseId: 'c',
          tool: 'Bash',
          kind: 'command',
          target: 'npm run build',
        }),
      )?.text,
    ).toBe('Ran npm run build');
    expect(log.push(ev('compaction', { phase: 'start' }))).toBeNull();
    expect(log.push(ev('compaction', { phase: 'end' }))?.text).toBe('Context compacted');
  });

  it('lists newest first, filters by agent and forgets a removed agent', () => {
    const log = new TimelineLog();
    log.push(ev('note', { text: 'one' }, { agentId: 'a' }));
    log.push(ev('note', { text: 'two' }, { agentId: 'b' }));
    log.push(ev('note', { text: 'three' }, { agentId: 'a' }));
    expect(log.entries().map((e) => e.text)).toEqual(['three', 'two', 'one']);
    expect(log.forAgent('a').map((e) => e.text)).toEqual(['three', 'one']);
    log.forgetAgent('a');
    expect(log.entries().map((e) => e.text)).toEqual(['two']);
  });

  it('drops the oldest past its capacity and ignores a repeated event', () => {
    const log = new TimelineLog(3);
    for (let i = 0; i < 5; i++) log.push(ev('note', { text: `n${i}` }));
    expect(log.entries().map((e) => e.text)).toEqual(['n4', 'n3', 'n2']);
    const last = log.entries()[0]!;
    expect(
      log.push({
        ...ev('note', { text: 'dup' }),
        seq: Number(last.id.split('-')[1]),
        ts: Number(last.id.split('-')[0]),
      } as AgentEvent),
    ).toBeNull();
    expect(TIMELINE_CAPACITY).toBeGreaterThan(100);
  });

  it('says how long ago something happened', () => {
    expect(agoText(1000, 3000)).toBe('just now');
    expect(agoText(0, 30_000)).toBe('30 s ago');
    expect(agoText(0, 5 * 60_000)).toBe('5 min ago');
    expect(agoText(0, 3 * 3_600_000)).toBe('3 h ago');
    expect(agoText(0, 30 * 3_600_000)).toBe('a day ago');
  });
});
