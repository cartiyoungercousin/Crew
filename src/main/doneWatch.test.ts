import { describe, expect, it, vi } from 'vitest';
import type { AgentEvent } from '@shared/events';
import { DONE_WATCH_BODIES, DoneWatch, agentFolder, openAgentFolder } from './doneWatch';
import { isId } from './ipcValidation';

function setup(names: Record<string, string> = { a1: 'Mia', a2: 'Leo' }) {
  const live = { ...names };
  const notify = vi.fn();
  const onChanged = vi.fn();
  const focusAgent = vi.fn();
  const watch = new DoneWatch({
    getName: (id) => live[id],
    onChanged,
    notify,
    focusAgent,
  });
  return { watch, notify, onChanged, focusAgent, live };
}

function event(
  agentId: string,
  type: 'turn_end' | 'error' | 'tool_request' | 'thinking' | 'terminal_wait',
  extra: { parentId?: string; reason?: string; waiting?: boolean } = {},
): AgentEvent {
  const payload =
    type === 'turn_end'
      ? { reason: extra.reason ?? 'done' }
      : type === 'error'
        ? { message: 'secret reply text' }
        : type === 'tool_request'
          ? {
              requestId: 'r',
              toolUseId: 't',
              tool: 'Bash',
              kind: 'command',
              target: 'rm -rf secret',
              workspace: '/w',
              alwaysAllowKey: null,
            }
          : type === 'terminal_wait'
            ? { waiting: extra.waiting ?? true, waitId: 'w', kind: 'question', text: 'secret?' }
            : {};
  return {
    seq: 1,
    ts: 1,
    agentId,
    turnId: 'turn',
    ...(extra.parentId ? { parentId: extra.parentId } : {}),
    type,
    payload,
  } as unknown as AgentEvent;
}

describe('DoneWatch: a replay', () => {
  it('says nothing when a turn that only shows an old reply ends', () => {
    const { watch, notify } = setup();
    watch.toggle('a1');
    watch.handleEvent({ ...event('a1', 'turn_end'), replay: true });
    expect(notify).not.toHaveBeenCalled();
    watch.handleEvent(event('a1', 'turn_end'));
    expect(notify).toHaveBeenCalledTimes(1);
  });
});

describe('DoneWatch', () => {
  it('toggles on and off and publishes the list', () => {
    const { watch, onChanged } = setup();
    expect(watch.toggle('a1')).toBe(true);
    expect(onChanged).toHaveBeenLastCalledWith(['a1']);
    expect(watch.toggle('a1')).toBe(false);
    expect(onChanged).toHaveBeenLastCalledWith([]);
  });

  it('never watches an agent that does not exist', () => {
    const { watch, onChanged } = setup();
    expect(watch.toggle('nope')).toBe(false);
    expect(watch.list()).toEqual([]);
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('is one shot: the first turn end notifies, the next does not', () => {
    const { watch, notify, onChanged } = setup();
    watch.toggle('a1');
    watch.handleEvent(event('a1', 'turn_end'));
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith('Mia', DONE_WATCH_BODIES.done, expect.any(Function), {
      agentId: 'a1',
      state: 'done',
      ref: 'turn',
    });
    expect(onChanged).toHaveBeenLastCalledWith([]);
    watch.handleEvent(event('a1', 'turn_end'));
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('uses fixed templates for errors and approvals, never event text', () => {
    const { watch, notify } = setup();
    watch.toggle('a1');
    watch.handleEvent(event('a1', 'error'));
    watch.toggle('a1');
    watch.handleEvent(event('a1', 'tool_request'));
    watch.toggle('a1');
    watch.handleEvent(event('a1', 'turn_end', { reason: 'error' }));
    expect(notify.mock.calls.map((c) => c[1])).toEqual([
      DONE_WATCH_BODIES.error,
      `${DONE_WATCH_BODIES.approval} Bash`,
      DONE_WATCH_BODIES.error,
    ]);
    for (const call of notify.mock.calls) {
      expect(JSON.stringify(call.slice(0, 2))).not.toMatch(/secret/);
    }
  });

  it('a watched session at its own prompt tells too, and one that was stopped is not "Finished"', () => {
    const { watch, notify } = setup();
    watch.toggle('a1');
    watch.handleEvent(event('a1', 'terminal_wait', { waiting: false }));
    expect(notify).not.toHaveBeenCalled();
    watch.handleEvent(event('a1', 'terminal_wait'));
    watch.toggle('a1');
    watch.handleEvent(event('a1', 'turn_end', { reason: 'stopped' }));
    expect(notify.mock.calls.map((c) => c[1])).toEqual([
      DONE_WATCH_BODIES.waiting,
      DONE_WATCH_BODIES.stopped,
    ]);
    expect(JSON.stringify(notify.mock.calls)).not.toMatch(/secret/);
  });

  it('ignores helper (parentId) events, other agents and other event types', () => {
    const { watch, notify } = setup();
    watch.toggle('a1');
    watch.handleEvent(event('a1', 'turn_end', { parentId: 'sub1' }));
    watch.handleEvent(event('a2', 'turn_end'));
    watch.handleEvent(event('a1', 'thinking'));
    expect(notify).not.toHaveBeenCalled();
    expect(watch.list()).toEqual(['a1']);
  });

  it('a card a helper raised is told too: the agent waits for the owner either way', () => {
    const { watch, notify } = setup();
    watch.toggle('a1');
    watch.handleEvent(event('a1', 'tool_request', { parentId: 'sub1' }));
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0]![1]).toBe(`${DONE_WATCH_BODIES.approval} Bash`);
  });

  it('the notification click focuses that agent', () => {
    const { watch, notify, focusAgent } = setup();
    watch.toggle('a2');
    watch.handleEvent(event('a2', 'turn_end'));
    notify.mock.calls[0]![2]();
    expect(focusAgent).toHaveBeenCalledWith('a2');
  });

  it('drops an agent that is gone', () => {
    const { watch, notify, onChanged } = setup();
    watch.toggle('a1');
    watch.toggle('a2');
    watch.agentsChanged(['a2']);
    expect(watch.list()).toEqual(['a2']);
    expect(onChanged).toHaveBeenLastCalledWith(['a2']);
    watch.handleEvent(event('a1', 'turn_end'));
    expect(notify).not.toHaveBeenCalled();
  });

  it('removes the watch without a notification when the agent vanished before the event', () => {
    const { watch, notify, live } = setup();
    watch.toggle('a1');
    delete live.a1;
    watch.handleEvent(event('a1', 'turn_end'));
    expect(notify).not.toHaveBeenCalled();
    expect(watch.list()).toEqual([]);
  });

  it('names the agent and its room in the title, and what an approval asks in the line', () => {
    const notify = vi.fn();
    const watch = new DoneWatch({
      getName: () => 'Scout',
      getPlace: () => 'web-app',
      onChanged: vi.fn(),
      notify,
      focusAgent: vi.fn(),
    });
    watch.toggle('s1');
    watch.handleEvent({
      seq: 1,
      ts: 1,
      agentId: 's1',
      turnId: 't9',
      type: 'tool_request',
      payload: {
        requestId: 'req-7',
        toolUseId: 'u',
        tool: 'Edit',
        kind: 'edit',
        target: 'C:\\work\\web-app\\src\\app.ts',
        workspace: 'C:\\work\\web-app',
        alwaysAllowKey: null,
      },
    } as AgentEvent);
    expect(notify).toHaveBeenCalledWith(
      'Scout in web-app',
      'Needs you: approve Edit app.ts',
      expect.any(Function),
      { agentId: 's1', state: 'approval', ref: 'req-7' },
    );
    expect(notify.mock.calls[0]![0]).not.toBe('Crew');
  });
});

describe('openAgentFolder', () => {
  const configs: Record<string, Parameters<typeof agentFolder>[0]> = {
    own: { workspacePath: '/work/own' },
    term: { workspacePath: '', external: { sessionId: 's', cwd: '/work/term' } },
  };
  const make = () => {
    const openPath = vi.fn(async (_dir: string) => '');
    return { openPath, deps: { ensureDir: vi.fn(), openPath } };
  };

  it("opens the agent's own workspace, or a terminal session's cwd", async () => {
    const { deps, openPath } = make();
    await expect(openAgentFolder('own', (id) => configs[id], deps)).resolves.toEqual({ ok: true });
    await openAgentFolder('term', (id) => configs[id], deps);
    expect(openPath.mock.calls.map((c) => c[0])).toEqual(['/work/own', '/work/term']);
  });

  it('refuses a path where an agent id belongs, and never opens it', async () => {
    const { deps, openPath } = make();
    for (const sent of ['C:\\Windows', '/etc', '../..', '/work/own']) {
      const result = await openAgentFolder(sent, (id) => configs[id], deps);
      expect(result.ok).toBe(false);
    }
    expect(openPath).not.toHaveBeenCalled();
  });

  it('the renderer-facing check rejects non-strings and empty ids', () => {
    expect(isId({ path: '/etc' })).toBe(false);
    expect(isId('')).toBe(false);
    expect(isId(undefined)).toBe(false);
  });

  it('reports a failure from the file manager', async () => {
    const deps = { ensureDir: vi.fn(), openPath: vi.fn(async () => 'nope') };
    await expect(openAgentFolder('own', (id) => configs[id], deps)).resolves.toEqual({
      ok: false,
      error: 'nope',
    });
  });
});
