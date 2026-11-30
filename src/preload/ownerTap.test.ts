import { describe, expect, it, vi } from 'vitest';
import type { CrewApi } from '@shared/ipc';
import type { OwnerAction } from '@shared/ownerAction';
import { createOwnerTap } from './ownerTap';

function fakeApi(ok = true) {
  const calls: string[] = [];
  const api = {
    sendMessage: vi.fn(async () => {
      calls.push('send');
      return ok ? { ok: true } : { ok: false, error: 'no' };
    }),
    answerApproval: vi.fn(async () => {
      calls.push('answer');
    }),
    startHandoff: vi.fn(async () => {
      calls.push('handoff');
      return ok ? { ok: true } : { ok: false, error: 'no' };
    }),
    broadcastMessage: vi.fn(async () => {
      calls.push('broadcast');
      return ok ? { ok: true, sent: 2 } : { ok: false, error: 'no' };
    }),
    startWorkflow: vi.fn(async () => {
      calls.push('workflow');
      return ok ? { ok: true } : { ok: false, error: 'no' };
    }),
    assignTask: vi.fn(async () => {
      calls.push('assign');
      return ok
        ? { ok: true, task: { title: 'Fix the login bug' }, turnId: 't1' }
        : { ok: false, error: 'no' };
    }),
    // Calls the tap must NOT wrap (they come straight through)
    decideWorkflowGate: vi.fn(async () => ({ ok: true })),
  };
  return { api: api as unknown as CrewApi, calls, raw: api };
}

function tapped(ok = true) {
  const f = fakeApi(ok);
  const originals = { ...f.raw };
  const tap = createOwnerTap();
  const seen: OwnerAction[] = [];
  tap.subscribe((a) => seen.push(a));
  tap.install(f.api);
  return { ...f, tap, seen, originals };
}

describe('the owner tap (what the avatar hears about)', () => {
  it('reports a message after it was sent, and returns the original result untouched', async () => {
    const { api, seen, calls, originals } = tapped();
    const result = await api.sendMessage('a1', 'hello world');
    expect(result).toEqual({ ok: true });
    expect(calls).toEqual(['send']);
    expect(originals.sendMessage).toHaveBeenCalledWith('a1', 'hello world');
    expect(seen).toEqual([{ type: 'message', agentId: 'a1', text: 'hello world' }]);
  });

  it('reports allow and deny from the approval decision', async () => {
    const { api, seen } = tapped();
    await api.answerApproval('a1', 'r1', 'allow_once');
    await api.answerApproval('a2', 'r2', 'deny');
    await api.answerApproval('a3', 'r3', 'always_allow');
    expect(seen.map((a) => a.type)).toEqual(['allow', 'deny', 'allow']);
  });

  it('reports a handoff, a broadcast and a workflow start', async () => {
    const { api, seen } = tapped();
    await api.startHandoff({ fromAgentId: 'a', toAgentId: 'b' } as never);
    await api.broadcastMessage(['a', 'b'], 'hi all');
    await api.startWorkflow('w1', 'go');
    expect(seen).toEqual([
      { type: 'handoff', fromId: 'a', toId: 'b' },
      { type: 'broadcast', agentIds: ['a', 'b'] },
      { type: 'workflow', workflowId: 'w1' },
    ]);
  });

  it('reports a task card dropped on an agent as a message to it', async () => {
    const { api, seen, calls } = tapped();
    await api.assignTask('task1', 'a2');
    expect(calls).toEqual(['assign']);
    expect(seen).toEqual([{ type: 'message', agentId: 'a2', text: 'Fix the login bug' }]);
  });

  it('does not wrap a workflow gate decision (the avatar does not animate it)', async () => {
    const { api, seen, raw, originals } = tapped();
    expect(api.decideWorkflowGate).toBe(originals.decideWorkflowGate);
    await api.decideWorkflowGate('run1', { decision: 'approve' } as never);
    expect(raw.decideWorkflowGate).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([]);
  });

  it('says nothing when the call did not succeed (nothing happened, so there is nothing to react to)', async () => {
    const { api, seen } = tapped(false);
    await api.sendMessage('a1', 'hello there');
    await api.startHandoff({ fromAgentId: 'a', toAgentId: 'b' } as never);
    await api.broadcastMessage(['a'], 'hi');
    await api.startWorkflow('w', 'x');
    await api.assignTask('t', 'a');
    expect(seen).toEqual([]);
  });

  it('calls every original exactly once, before anything is reported, and never any other call', async () => {
    const f = fakeApi();
    const originals = { ...f.raw };
    const order: string[] = [];
    originals.sendMessage.mockImplementationOnce(async () => {
      order.push('call');
      return { ok: true };
    });
    const tap = createOwnerTap();
    tap.subscribe((a) => order.push(`event:${a.type}`));
    tap.install(f.api);
    await f.api.sendMessage('a', 'one two three');
    expect(order).toEqual(['call', 'event:message']);
    expect(originals.sendMessage).toHaveBeenCalledTimes(1);
    for (const other of [
      originals.startHandoff,
      originals.broadcastMessage,
      originals.startWorkflow,
    ])
      expect(other).not.toHaveBeenCalled();
  });

  it('a listener that throws never changes what the owner call returns', async () => {
    const { api, tap, seen } = tapped();
    tap.subscribe(() => {
      throw new Error('broken listener');
    });
    await expect(api.sendMessage('a', 'hello there')).resolves.toEqual({ ok: true });
    expect(seen).toHaveLength(1); // the other listener still heard it
  });

  it('unsubscribe stops the reports', async () => {
    const f = fakeApi();
    const tap = createOwnerTap();
    const seen: OwnerAction[] = [];
    const off = tap.subscribe((a) => seen.push(a));
    tap.install(f.api);
    off();
    await f.api.sendMessage('a', 'hello there');
    expect(seen).toEqual([]);
  });

  it('works with no listener at all', async () => {
    const f = fakeApi();
    createOwnerTap().install(f.api);
    await expect(f.api.broadcastMessage(['a'], 'hi')).resolves.toMatchObject({ ok: true });
  });
});
