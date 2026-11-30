import { beforeEach, describe, expect, it } from 'vitest';
import type { AgentConfig, AgentState, SubagentInfo } from '@shared/agent';
import { createAgentState } from '@shared/agentReducer';
import type { AgentEvent, AgentEventPayloads } from '@shared/events';
import type { OffTrackAlert } from '@shared/offTrack';
import { STALL_QUIET_MS } from '@shared/offTrackConfig';
import { DISMISS_MEMORY_MS, OffTrackService } from './OffTrackService';

const MIN = 60_000;

const config = (id: string, extra: Partial<AgentConfig> = {}): AgentConfig => ({
  id,
  name: id,
  role: 'Tester',
  color: '#74b9e8',
  voice: null,
  voiceMuted: false,
  workspacePath: 'C:/work/app',
  model: null,
  adapter: 'mock',
  permissionProfile: 'ask',
  ...extra,
});

let now = 5_000_000;
let enabled = true;
let agents: Map<string, AgentState>;
let alerts: OffTrackAlert[];
let changes: number;
let service: OffTrackService;
let seq = 0;
let n = 0;

const send = <K extends keyof AgentEventPayloads>(
  agentId: string,
  type: K,
  payload: AgentEventPayloads[K],
  parentId?: string,
): void => {
  seq += 1;
  service.handleEvent({
    seq,
    agentId,
    turnId: 't1',
    ts: now,
    type,
    payload,
    ...(parentId !== undefined ? { parentId } : {}),
  } as AgentEvent);
};

const fail = (agentId: string, command: string, parentId?: string): void => {
  const id = `u${++n}`;
  send(
    agentId,
    'tool_start',
    { toolUseId: id, tool: 'Bash', kind: 'command', target: command },
    parentId,
  );
  now += 1000;
  send(
    agentId,
    'tool_output',
    { toolUseId: id, tail: 'Exit code 1\nbroke', tool: 'Bash', isError: true },
    parentId,
  );
  send(agentId, 'tool_result', { toolUseId: id, ok: false }, parentId);
  now += 10_000;
};

const pass = (agentId: string, command: string): void => {
  const id = `u${++n}`;
  send(agentId, 'tool_start', { toolUseId: id, tool: 'Bash', kind: 'command', target: command });
  now += 1000;
  send(agentId, 'tool_result', { toolUseId: id, ok: true });
  now += 10_000;
};

const add = (id: string, patch: Partial<AgentState> = {}, cfg: Partial<AgentConfig> = {}): void => {
  agents.set(id, { ...createAgentState(config(id, cfg)), ...patch });
};

beforeEach(() => {
  now = 5_000_000;
  enabled = true;
  seq = 0;
  n = 0;
  agents = new Map();
  alerts = [];
  changes = 0;
  service = new OffTrackService({
    now: () => now,
    isEnabled: () => enabled,
    getAgent: (id) => agents.get(id),
    onChanged: (list) => {
      alerts = list;
      changes += 1;
    },
  });
});

describe('OffTrackService', () => {
  it('raises one alert for a repeating failure, once, and keeps the same id while it grows', () => {
    add('a', { busy: true });
    send('a', 'turn_start', { userMessage: 'go' });
    fail('a', 'npm test');
    fail('a', 'npm test');
    expect(alerts).toEqual([]);
    fail('a', 'npm test');
    expect(alerts).toHaveLength(1);
    const first = alerts[0] as OffTrackAlert;
    expect(first).toMatchObject({
      agentId: 'a',
      kind: 'failing',
      reason: '`npm test` failed 3 times in a row',
    });
    const fires = changes;
    fail('a', 'npm test');
    expect(alerts[0]?.id).toBe(first.id);
    expect(alerts[0]?.reason).toBe('`npm test` failed 4 times in a row');
    expect(changes).toBeGreaterThan(fires); // the words changed, so the window is told; still one alert
    expect(alerts).toHaveLength(1);
  });

  it('a passing run ends the episode and removes the alert', () => {
    add('a', { busy: true });
    send('a', 'turn_start', { userMessage: 'go' });
    for (let i = 0; i < 3; i++) fail('a', 'npm test');
    expect(alerts).toHaveLength(1);
    pass('a', 'npm test');
    expect(alerts).toEqual([]);
  });

  it('Dismiss stays dismissed while the pattern lasts, and a new episode after a reset alerts again', () => {
    add('a', { busy: true });
    send('a', 'turn_start', { userMessage: 'go' });
    for (let i = 0; i < 3; i++) fail('a', 'npm test');
    expect(service.dismiss((alerts[0] as OffTrackAlert).id)).toBe(true);
    expect(alerts).toEqual([]);
    fail('a', 'npm test');
    fail('a', 'npm test');
    expect(alerts).toEqual([]);
    pass('a', 'npm test'); // the pattern resets
    now += DISMISS_MEMORY_MS + MIN;
    service.tick();
    for (let i = 0; i < 3; i++) fail('a', 'npm test');
    expect(alerts).toHaveLength(1); // a new episode: it says so again
  });

  it('raises a stall from the timer, with no event', () => {
    add('a', { busy: true });
    send('a', 'turn_start', { userMessage: 'go' });
    now += STALL_QUIET_MS + 2 * MIN;
    service.tick();
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ kind: 'stalled' });
    expect(alerts[0]?.reason).toMatch(/^No progress for 1[0-9] min$/);
    send('a', 'thinking', {});
    expect(alerts).toEqual([]);
  });

  it('a waiting approval, a usage limit, running helpers and an idle agent are not stalls', () => {
    add('a', { busy: true });
    send('a', 'turn_start', { userMessage: 'go' });
    now += 3 * STALL_QUIET_MS;
    agents.set('a', {
      ...(agents.get('a') as AgentState),
      pendingApprovals: [{ requestId: 'r' } as never],
    });
    service.tick();
    expect(alerts).toEqual([]);
    agents.set('a', { ...(agents.get('a') as AgentState), pendingApprovals: [], busy: false });
    service.tick();
    expect(alerts).toEqual([]);
    agents.set('a', {
      ...(agents.get('a') as AgentState),
      busy: true,
      subagents: [
        { id: 'h', description: 'Review', visual: 'thinking', label: '' } as SubagentInfo,
      ],
    });
    service.tick();
    expect(alerts).toEqual([]);
  });

  it("a terminal session's background commands are not a stall", () => {
    add(
      'a',
      { busy: true },
      {
        adapter: 'external',
        external: {
          sessionId: 's',
          cwd: 'C:/work/app',
          background: [{ id: 'b', description: 'dev server', startedAt: 1 }],
        },
      },
    );
    send('a', 'turn_start', { userMessage: 'go' });
    now += 3 * STALL_QUIET_MS;
    service.tick();
    expect(alerts).toEqual([]);
  });

  it('a helper that keeps failing alerts under its own name, and goes when the helper finishes', () => {
    const helper = {
      id: 'h1',
      description: 'Fix the login tests',
      visual: 'running',
      label: '',
    } as SubagentInfo;
    add('a', { busy: true, subagents: [helper] });
    send('a', 'turn_start', { userMessage: 'go' });
    for (let i = 0; i < 3; i++) fail('a', 'npm test', 'h1');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ agentId: 'a', helperId: 'h1', kind: 'failing' });
    expect(alerts[0]?.reason).toBe(
      'Helper “Fix the login tests”: `npm test` failed 3 times in a row',
    );
    // the helper finished (it is no longer running): a finished helper never alerts
    agents.set('a', { ...(agents.get('a') as AgentState), subagents: [] });
    service.tick();
    expect(alerts).toEqual([]);
  });

  it("a helper's silence is never a stall, and the lead's own work is separate from it", () => {
    const helper = {
      id: 'h1',
      description: 'Research',
      visual: 'running',
      label: '',
    } as SubagentInfo;
    add('a', { busy: true, subagents: [helper] });
    send('a', 'turn_start', { userMessage: 'go' });
    send('a', 'tool_start', { toolUseId: 'x', tool: 'Bash', kind: 'command', target: 'ls' }, 'h1');
    now += 3 * 60 * MIN;
    service.tick();
    expect(alerts).toEqual([]);
  });

  it('switching the setting off clears every alert; nothing is followed while it is off', () => {
    add('a', { busy: true });
    send('a', 'turn_start', { userMessage: 'go' });
    for (let i = 0; i < 3; i++) fail('a', 'npm test');
    expect(alerts).toHaveLength(1);
    enabled = false;
    service.settingsChanged();
    expect(alerts).toEqual([]);
    for (let i = 0; i < 5; i++) fail('a', 'npm test');
    expect(alerts).toEqual([]);
    enabled = true;
    service.settingsChanged();
    expect(alerts).toEqual([]); // starts afresh: it had seen nothing while off
  });

  it('an agent that leaves takes its alert with it', () => {
    add('a', { busy: true });
    send('a', 'turn_start', { userMessage: 'go' });
    for (let i = 0; i < 3; i++) fail('a', 'npm test');
    expect(alerts).toHaveLength(1);
    agents.delete('a');
    service.agentsChanged([]);
    expect(alerts).toEqual([]);
  });

  it('the clearest alert wins when several things look off', () => {
    add('a', { busy: true });
    send('a', 'turn_start', { userMessage: 'go' });
    for (let i = 0; i < 3; i++) fail('a', 'npm test');
    now += STALL_QUIET_MS + MIN;
    service.tick();
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.kind).toBe('failing');
  });

  it('only changes are announced', () => {
    add('a', { busy: true });
    send('a', 'turn_start', { userMessage: 'go' });
    const before = changes;
    service.tick();
    service.tick();
    expect(changes).toBe(before);
  });
});
