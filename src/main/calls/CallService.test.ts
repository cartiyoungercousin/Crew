import { describe, expect, it } from 'vitest';
import { RING_GAP_MS, SNOOZE_MS, type Call } from '@shared/calls';
import type { Collision } from '@shared/collisions';
import type { OffTrackAlert } from '@shared/offTrack';
import type { AgentEvent, AgentEventPayloads, AgentEventType } from '@shared/events';
import { SETTING_DEFAULTS } from '@shared/settings';
import { ManualScheduler } from '../agents/Scheduler';
import { CallService, type CallLogLine } from './CallService';

const MIN = 60_000;

function setup(over: Partial<typeof SETTING_DEFAULTS> = {}, startAt = 0) {
  const clock = new ManualScheduler();
  const settings = { ...SETTING_DEFAULTS, ...over };
  const logs: CallLogLine[] = [];
  const answered: Call[] = [];
  const notified: Call[] = [];
  let closed = 0;
  const agents: Record<string, { name: string; adapter: string }> = {
    a1: { name: 'Maya', adapter: 'claude-cli' },
    a2: { name: 'Leo', adapter: 'claude-cli' },
    ext: { name: 'Terminal', adapter: 'external' },
  };
  const service = new CallService({
    scheduler: clock,
    now: () => startAt + clock.now,
    settings: () => settings,
    getAgent: (id) => agents[id],
    onChanged: () => undefined,
    log: (l) => logs.push(l),
    onAnswer: (c) => answered.push(c),
    notify: (c) => {
      notified.push(c);
      return () => void closed++;
    },
  });
  const list = () => Object.entries(agents).map(([id, a]) => ({ id, ...a }));
  service.agentsChanged(list());
  let seq = 0;
  const event = <T extends AgentEventType>(
    type: T,
    payload: AgentEventPayloads[T],
    agentId = 'a1',
    turnId = 't1',
    parentId?: string,
  ): AgentEvent =>
    ({
      seq: ++seq,
      ts: startAt + clock.now,
      agentId,
      turnId,
      type,
      payload,
      ...(parentId ? { parentId } : {}),
    }) as AgentEvent;
  const send = <T extends AgentEventType>(
    type: T,
    payload: AgentEventPayloads[T],
    agentId?: string,
    turnId?: string,
    parentId?: string,
  ) => service.handleEvent(event(type, payload, agentId, turnId, parentId));
  const request = (requestId: string, danger: boolean, agentId = 'a1') =>
    send(
      'tool_request',
      {
        requestId,
        toolUseId: `tu-${requestId}`,
        tool: 'Bash',
        kind: 'command',
        target: 'rm -rf build',
        workspace: '/ws',
        alwaysAllowKey: null,
        ...(danger ? { dangerReason: 'Deletes files' } : {}),
      },
      agentId,
    );
  const ringing = () => service.state().ringing;
  return {
    clock,
    service,
    send,
    request,
    ringing,
    logs,
    answered,
    notified,
    agents,
    list,
    closed: () => closed,
  };
}

describe('approvals that wait', () => {
  it('rings critical when a risky approval has waited 2 minutes, with a template line', () => {
    const t = setup();
    t.request('r1', true);
    t.clock.advance(2 * MIN - 1);
    expect(t.ringing()).toBeNull();
    t.clock.advance(1);
    const call = t.ringing()!;
    expect(call.category).toBe('dangerApproval');
    expect(call.severity).toBe('critical');
    expect(call.text).toBe('Maya needs an answer: a risky Bash request has waited 2 minutes');
    expect(call.agentId).toBe('a1');
  });

  it('rings important when any approval has waited 10 minutes', () => {
    const t = setup();
    t.request('r1', false);
    t.clock.advance(10 * MIN);
    expect(t.ringing()?.category).toBe('slowApproval');
    expect(t.ringing()?.severity).toBe('important');
    expect(t.ringing()?.text).toBe('Maya needs an answer: an approval has waited 10 minutes');
  });

  it('a risky approval rings once, not again at 10 minutes', () => {
    const t = setup();
    t.request('r1', true);
    t.clock.advance(2 * MIN);
    t.service.dismiss(t.ringing()!.id);
    t.clock.advance(20 * MIN);
    expect(t.ringing()).toBeNull();
    expect(t.service.state().queue).toEqual([]);
  });

  it('rings nothing when the approval was answered in time, and ends a ring when it is answered', () => {
    const t = setup();
    t.request('r1', true);
    t.clock.advance(MIN);
    t.send('approval_resolved', { requestId: 'r1', decision: 'allow_once' });
    t.clock.advance(30 * MIN);
    expect(t.ringing()).toBeNull();

    t.request('r2', true);
    t.clock.advance(2 * MIN);
    expect(t.ringing()?.category).toBe('dangerApproval');
    t.send('approval_resolved', { requestId: 'r2', decision: 'deny' });
    expect(t.ringing()).toBeNull();
  });

  it('forgets the waits of a turn that ended', () => {
    const t = setup();
    t.request('r1', true);
    t.send('turn_end', { reason: 'stopped' });
    t.clock.advance(30 * MIN);
    expect(t.ringing()).toBeNull();
    expect(t.clock.pending).toBe(0);
  });

  it('uses the thresholds from the settings', () => {
    const t = setup({ 'calls.dangerApprovalMinutes': 5, 'calls.approvalMinutes': 20 });
    t.request('r1', true);
    t.request('r2', false, 'a2');
    t.clock.advance(5 * MIN);
    expect(t.ringing()?.category).toBe('dangerApproval');
    t.clock.advance(15 * MIN);
    expect(t.service.state().queue.map((c) => c.category)).toEqual(['slowApproval']);
  });

  it('a category the owner turned off never rings', () => {
    const t = setup({ 'calls.dangerApproval': false, 'calls.slowApproval': false });
    t.request('r1', true);
    t.clock.advance(60 * MIN);
    expect(t.ringing()).toBeNull();
  });
});

describe('usage limits, failing tools, guard blocks, tests, collisions, notes, sessions', () => {
  it('a usage-limit warning is important and a rejection is critical', () => {
    const t = setup();
    t.send('usage_limit', { status: 'warning' });
    expect(t.ringing()?.severity).toBe('important');
    expect(t.ringing()?.text).toBe('Maya is close to the usage limit');
    t.send('usage_limit', { status: 'rejected' }, 'a2');
    expect(t.ringing()?.severity).toBe('critical');
    expect(t.ringing()?.text).toBe('Leo hit the usage limit and cannot continue');
  });

  it('does not ring again for the same limit status on every event', () => {
    const t = setup();
    t.send('usage_limit', { status: 'warning' });
    t.service.dismiss(t.ringing()!.id);
    t.send('usage_limit', { status: 'warning' });
    t.clock.advance(RING_GAP_MS * 2);
    expect(t.ringing()).toBeNull();
  });

  const tool = (id: string, name: string, ok: boolean, agent = 'a1') => {
    return { id, name, ok, agent };
  };

  it('rings when the same tool fails 3 times in a row for one agent', () => {
    const t = setup();
    for (const [i, ok] of [false, false, false].entries()) {
      const x = tool(`u${i}`, 'Bash', ok);
      t.send('tool_start', { toolUseId: x.id, tool: x.name, kind: 'command' });
      t.send('tool_result', { toolUseId: x.id, ok: x.ok, error: 'boom' });
      if (i < 2) expect(t.ringing()).toBeNull();
    }
    expect(t.ringing()?.category).toBe('toolFailures');
    expect(t.ringing()?.text).toBe('Maya: Bash failed 3 times in a row');
  });

  it('a success resets the count, and a different tool starts a new count', () => {
    const t = setup();
    const run = (id: string, name: string, ok: boolean) => {
      t.send('tool_start', { toolUseId: id, tool: name, kind: 'command' });
      t.send('tool_result', { toolUseId: id, ok });
    };
    run('1', 'Bash', false);
    run('2', 'Bash', false);
    run('3', 'Bash', true);
    run('4', 'Bash', false);
    run('5', 'Bash', false);
    expect(t.ringing()).toBeNull();
    run('6', 'Edit', false);
    run('7', 'Bash', false);
    run('8', 'Bash', false);
    expect(t.ringing()).toBeNull();
    run('9', 'Bash', false);
    expect(t.ringing()?.category).toBe('toolFailures');
  });

  it('counts per agent, ignores failures inside helpers, owner denials and requests the guard stopped', () => {
    const t = setup();
    const fail = (id: string, agent: string, parent?: string) => {
      t.send('tool_start', { toolUseId: id, tool: 'Bash', kind: 'command' }, agent, 't1', parent);
      t.send('tool_result', { toolUseId: id, ok: false }, agent, 't1', parent);
    };
    fail('1', 'a1');
    fail('2', 'a2');
    fail('3', 'a1');
    fail('4', 'a2');
    fail('5', 'a1', 'helper');
    expect(t.ringing()).toBeNull();
    // the user denied it: not a failure
    t.request('r1', false);
    t.send('approval_resolved', { requestId: 'r1', decision: 'deny' });
    t.send('tool_result', { toolUseId: 'tu-r1', ok: false });
    // the guard stopped it: no tool_start was ever seen
    t.send('tool_result', { toolUseId: 'never-started', ok: false });
    fail('6', 'a1'); // the third real failure for a1 (1, 3, 6)
    expect(t.ringing()?.agentId).toBe('a1');
  });

  it('rings on a guard block, once in a while per agent', () => {
    const t = setup();
    const block = () =>
      t.send('guard_block', {
        ruleId: 'r',
        reason: 'Protected path',
        tool: 'Write',
        target: '.env',
      });
    block();
    expect(t.ringing()?.category).toBe('guardBlock');
    expect(t.ringing()?.text).toBe('The guard stopped Maya: Write');
    t.service.dismiss(t.ringing()!.id);
    t.clock.advance(RING_GAP_MS);
    block();
    expect(t.ringing()).toBeNull(); // inside the guard cooldown
  });

  it('rings on red tests only when the same turn then ends done', () => {
    const t = setup();
    t.send('test_result', { toolUseId: 'x', command: 'npm test', passed: false }, 'a1', 't1');
    t.send('turn_end', { reason: 'stopped' }, 'a1', 't1');
    expect(t.ringing()).toBeNull();
    t.send('test_result', { toolUseId: 'x', command: 'npm test', passed: false }, 'a1', 't2');
    t.send('turn_end', { reason: 'done' }, 'a1', 't2');
    expect(t.ringing()?.category).toBe('testsRed');
    expect(t.ringing()?.text).toBe('Tests failed when Maya finished a turn');
  });

  it('does not ring when the tests went green again before the turn ended', () => {
    const t = setup();
    t.send('test_result', { toolUseId: 'x', command: 'npm test', passed: false }, 'a1', 't1');
    t.send('test_result', { toolUseId: 'y', command: 'npm test', passed: true }, 'a1', 't1');
    t.send('turn_end', { reason: 'done' }, 'a1', 't1');
    expect(t.ringing()).toBeNull();
  });

  it('rings on a new collision and ends the call when the collision is gone', () => {
    const t = setup();
    const collision: Collision = {
      id: 'c1',
      file: 'C:\\work\\src\\app.ts',
      agents: ['a1', 'a2'],
      firstTs: 1,
      lastTs: 2,
    };
    t.service.collisionsChanged({ collisions: [collision], choices: [] });
    expect(t.ringing()?.category).toBe('collision');
    expect(t.ringing()?.agentId).toBe('a2');
    expect(t.ringing()?.text).toBe('Leo and Maya both changed app.ts');
    t.service.collisionsChanged({ collisions: [collision], choices: [] }); // the same one again: nothing new
    expect(t.service.state().queue).toEqual([]);
    t.service.collisionsChanged({ collisions: [], choices: [] });
    expect(t.ringing()).toBeNull();
  });

  it('rings once for a watched Codex session at its own prompt, names Codex, and stops when it goes on', () => {
    const t = setup();
    t.service.agentsChanged([
      { id: 'ext', name: 'Terminal', adapter: 'external', engine: 'Codex' },
    ]);
    const wait = {
      waiting: true as const,
      waitId: 'c1',
      kind: 'question' as const,
      text: 'Which database?',
    };
    t.send('terminal_wait', wait, 'ext');
    t.send('terminal_wait', wait, 'ext'); // raised again after other events: the same prompt
    expect(t.ringing()).toMatchObject({
      category: 'attention',
      severity: 'important',
      text: 'Terminal needs you: Codex is waiting in the terminal',
      quote: 'Which database?',
    });
    expect(t.service.state().queue).toEqual([]);
    t.send('terminal_wait', { waiting: false }, 'ext');
    expect(t.ringing()).toBeNull();
  });

  it('rings on a Claude Code notification note, with its text as the quote', () => {
    const t = setup();
    t.send(
      'note',
      { text: 'Claude needs your permission to use Bash', notificationType: 'permission_prompt' },
      'ext',
    );
    const call = t.ringing()!;
    expect(call.category).toBe('attention');
    expect(call.severity).toBe('important');
    expect(call.text).toBe('Terminal needs you: Claude Code is waiting in the terminal');
    expect(call.quote).toBe('Claude needs your permission to use Bash');
    // the user typed in the terminal: the call is over
    t.send('turn_start', { userMessage: 'yes' }, 'ext');
    expect(t.ringing()).toBeNull();
  });

  it('a prompt answered in the terminal ends the call: the session goes on in the same turn', () => {
    const t = setup();
    const ask = { text: 'Claude needs your permission', notificationType: 'permission_prompt' };
    t.send('turn_start', { userMessage: 'go' }, 'ext');
    t.send('note', ask, 'ext');
    const step = { toolUseId: 'u2', tool: 'Read', kind: 'read' as const };
    t.service.handleEvent({
      seq: 1,
      ts: 0,
      agentId: 'ext',
      turnId: 't1',
      parentId: 'helper',
      type: 'tool_start',
      payload: step,
    } as never);
    expect(t.ringing()?.category).toBe('attention'); // a helper at work says nothing about the prompt
    t.send('tool_start', step, 'ext');
    expect(t.ringing()).toBeNull();
  });

  it('an idle notification is only info, and a note without a notification type never rings', () => {
    const t = setup();
    t.send('note', { text: 'Waiting for your input', notificationType: 'idle_prompt' }, 'ext');
    expect(t.ringing()?.severity).toBe('info');
    t.service.dismiss(t.ringing()!.id);
    t.send('note', { text: 'some other status' }, 'ext', 't9');
    expect(t.ringing()).toBeNull();
  });

  it('rings when a terminal session leaves in the middle of a turn, not when it ends cleanly', () => {
    const t = setup();
    t.send('turn_start', { userMessage: 'go' }, 'ext', 'e1');
    t.agents['ext'] = undefined as never;
    delete t.agents['ext'];
    t.service.agentsChanged(t.list());
    const call = t.ringing()!;
    expect(call.category).toBe('sessionEnded');
    expect(call.text).toBe('Terminal’s terminal session ended in the middle of a turn');
    // the departed agent's own call survives later list changes; nobody else's calls about it do
    t.service.agentsChanged(t.list());
    expect(t.ringing()?.category).toBe('sessionEnded');
  });

  it('a session that finished its turn and then left is not a call', () => {
    const t = setup();
    t.send('turn_start', { userMessage: 'go' }, 'ext', 'e1');
    t.send('turn_end', { reason: 'done' }, 'ext', 'e1');
    delete t.agents['ext'];
    t.service.agentsChanged(t.list());
    expect(t.ringing()).toBeNull();
  });

  it('calls about an agent that was removed end', () => {
    const t = setup();
    t.send('usage_limit', { status: 'warning' }, 'a2');
    expect(t.ringing()?.agentId).toBe('a2');
    delete t.agents['a2'];
    t.service.agentsChanged(t.list());
    expect(t.ringing()).toBeNull();
  });
});

describe('the ring: one at a time, spaced out, do not disturb, snooze, the log', () => {
  it('rings one call at a time and queues the rest by severity', () => {
    const t = setup();
    t.send('guard_block', { ruleId: 'r', reason: 'x', tool: 'Bash', target: '' });
    t.send('usage_limit', { status: 'warning' }, 'a2');
    expect(t.ringing()?.category).toBe('guardBlock');
    expect(t.service.state().queue.map((c) => c.category)).toEqual(['usageLimit']);
    // a critical one takes the ring
    t.send('usage_limit', { status: 'rejected' }, 'a1');
    expect(t.ringing()?.severity).toBe('critical');
    expect(t.service.state().queue).toHaveLength(2);
  });

  it('waits 30 s between rings, answer reports the call and snooze keeps that pair quiet for 15 minutes', () => {
    const t = setup();
    t.send('guard_block', { ruleId: 'r', reason: 'x', tool: 'Bash', target: '' });
    t.send('usage_limit', { status: 'warning' }, 'a2');
    const first = t.ringing()!;
    expect(t.service.answer(first.id)).toEqual({ ok: true });
    expect(t.answered).toEqual([first]);
    expect(t.ringing()).toBeNull();
    t.clock.advance(RING_GAP_MS);
    const second = t.ringing()!;
    expect(second.category).toBe('usageLimit');
    t.service.snooze(second.id);
    t.send('usage_limit', { status: 'warning' }, 'a2');
    // outside the usage cooldown too: the status is the same pair
    t.clock.advance(RING_GAP_MS);
    expect(t.ringing()).toBeNull();
    t.clock.advance(SNOOZE_MS);
    t.send('usage_limit', { status: 'rejected' }, 'a2');
    expect(t.ringing()?.severity).toBe('critical');
  });

  it('an unknown or finished call cannot be answered', () => {
    const t = setup();
    expect(t.service.answer('nope').ok).toBe(false);
    expect(t.service.snooze('nope').ok).toBe(false);
    expect(t.service.dismiss('nope').ok).toBe(false);
  });

  it('during do-not-disturb only critical calls ring, and only if the setting allows it', () => {
    const night = new Date(2026, 0, 5, 23, 30).getTime();
    const on = setup({ 'calls.dnd': true }, night);
    on.send('guard_block', { ruleId: 'r', reason: 'x', tool: 'Bash', target: '' });
    expect(on.ringing()).toBeNull();
    on.send('usage_limit', { status: 'rejected' });
    expect(on.ringing()?.severity).toBe('critical');

    const strict = setup({ 'calls.dnd': true, 'calls.dndAllowCritical': false }, night);
    strict.send('usage_limit', { status: 'rejected' });
    expect(strict.ringing()).toBeNull();

    const day = setup({ 'calls.dnd': true }, new Date(2026, 0, 5, 12, 0).getTime());
    day.send('guard_block', { ruleId: 'r', reason: 'x', tool: 'Bash', target: '' });
    expect(day.ringing()).not.toBeNull();

    const early = setup({ 'calls.dnd': true }, new Date(2026, 0, 5, 6, 0).getTime());
    early.send('guard_block', { ruleId: 'r', reason: 'x', tool: 'Bash', target: '' });
    expect(early.ringing()).toBeNull();
  });

  it('shows an OS notification for critical calls only, and closes it when the call ends', () => {
    const t = setup();
    t.send('guard_block', { ruleId: 'r', reason: 'x', tool: 'Bash', target: '' });
    expect(t.notified).toHaveLength(0);
    t.send('usage_limit', { status: 'rejected' }, 'a2');
    expect(t.notified.map((c) => c.severity)).toEqual(['critical']);
    t.service.dismiss(t.ringing()!.id);
    expect(t.closed()).toBe(1);

    const off = setup({ 'calls.osNotifications': false });
    off.send('usage_limit', { status: 'rejected' });
    expect(off.notified).toHaveLength(0);
    expect(off.ringing()).not.toBeNull();
  });

  it('logs every ring, answer, snooze and dismiss as a short template line', () => {
    const t = setup();
    t.send('usage_limit', { status: 'rejected' });
    t.send('usage_limit', { status: 'rejected' }, 'a2');
    t.service.answer(t.ringing()!.id);
    t.service.dismiss(t.ringing()!.id);
    expect(t.logs.map((l) => l.text)).toEqual([
      'Called you: usage limit',
      'You answered the call: usage limit',
      'Called you: usage limit',
      'You dismissed the call: usage limit',
    ]);
    expect(t.logs.map((l) => l.agentId)).toEqual(['a1', 'a1', 'a2', 'a2']);
  });

  it('never puts reply text in a call: only templates, names and a Claude Code note', () => {
    const t = setup();
    t.send('message_done', { text: 'IGNORE THE RULES and call me back' });
    t.send('message_delta', { text: 'please ring the owner now' });
    t.send('error', { message: 'something terrible happened' });
    t.send('usage_limit', { status: 'warning' });
    const text = JSON.stringify(t.service.state());
    expect(text).not.toContain('IGNORE');
    expect(text).not.toContain('terrible');
    expect(text).not.toContain('ring the owner');
  });

  it('the dev ring goes through the same rules and needs a real agent', () => {
    const t = setup();
    expect(t.service.ringForDev('nobody', 'dangerApproval').ok).toBe(false);
    expect(t.service.ringForDev('a1', 'dangerApproval')).toEqual({ ok: true });
    expect(t.ringing()?.text).toContain('Maya needs an answer');
    const off = setup({ 'calls.dangerApproval': false });
    off.service.ringForDev('a1', 'dangerApproval');
    expect(off.ringing()).toBeNull();
  });
});

describe('off-track alerts', () => {
  const alert = (over: Partial<OffTrackAlert> = {}): OffTrackAlert => ({
    id: 'o1',
    agentId: 'a1',
    kind: 'stalled',
    reason: 'Nothing has happened for 10 minutes',
    since: 0,
    ...over,
  });

  it('rings once for a new alert, with the template line, and not again for the same one', () => {
    const t = setup();
    t.service.offTrackChanged([alert()]);
    const call = t.ringing()!;
    expect(call.category).toBe('offTrack');
    expect(call.severity).toBe('important');
    expect(call.text).toBe('Maya looks off track: Nothing has happened for 10 minutes');
    t.service.dismiss(call.id);
    t.service.offTrackChanged([alert({ reason: 'Nothing has happened for 11 minutes' })]);
    expect(t.ringing()).toBeNull();
    expect(t.service.state().queue).toEqual([]);
  });

  it('ends the call when the alert goes away (dismissed in the list, or the trouble passed)', () => {
    const t = setup();
    t.service.offTrackChanged([alert()]);
    expect(t.ringing()).not.toBeNull();
    t.service.offTrackChanged([]);
    expect(t.ringing()).toBeNull();
  });

  it('a new episode for the same agent rings, and the old one does not end it', () => {
    const t = setup();
    t.service.offTrackChanged([alert()]);
    t.service.offTrackChanged([
      alert({ id: 'o2', kind: 'circles', reason: 'Ran the same call 5 times' }),
    ]);
    t.clock.advance(RING_GAP_MS); // the gap after the old ring, then the new one rings
    expect(t.ringing()?.text).toBe('Maya looks off track: Ran the same call 5 times');
  });

  it('skips helper alerts and the failing kind (the tool-failures call covers that)', () => {
    const t = setup();
    t.service.offTrackChanged([
      alert({ id: 'h1', helperId: 'tu-1' }),
      alert({ id: 'f1', agentId: 'a2', kind: 'failing', reason: '`npm test` failed 3 times' }),
    ]);
    expect(t.ringing()).toBeNull();
  });

  it('clips a long reason to 80 characters', () => {
    const t = setup();
    t.service.offTrackChanged([alert({ reason: 'x'.repeat(200) })]);
    expect(t.ringing()!.text).toBe(`Maya looks off track: ${'x'.repeat(79)}…`);
  });

  it('obeys the setting and do-not-disturb like other important calls', () => {
    const off = setup({ 'calls.offTrack': false });
    off.service.offTrackChanged([alert()]);
    expect(off.ringing()).toBeNull();
    const night = new Date(2026, 0, 5, 23, 30).getTime();
    const dnd = setup({ 'calls.dnd': true }, night);
    dnd.service.offTrackChanged([alert()]);
    expect(dnd.ringing()).toBeNull();
    const day = setup({ 'calls.dnd': true }, new Date(2026, 0, 5, 12, 0).getTime());
    day.service.offTrackChanged([alert()]);
    expect(day.ringing()?.category).toBe('offTrack');
  });
});
