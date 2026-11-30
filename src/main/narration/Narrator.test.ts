import { describe, expect, it } from 'vitest';
import type { AgentConfig, AgentStateLite } from '@shared/agent';
import type { AgentEvent, AgentEventPayloads } from '@shared/events';
import type { Handoff } from '@shared/handoff';
import type { NarrationMessage } from '@shared/narration';
import { Narrator } from './Narrator';

const config = (id: string, name: string, voiceMuted = false): AgentConfig => ({
  id,
  name,
  role: 'R',
  color: '#fff',
  voice: null,
  voiceMuted,
  workspacePath: 'C:/w',
  model: null,
  adapter: 'mock',
  permissionProfile: 'ask',
});

function setup(options: { enabled?: boolean; muted?: string[] } = {}) {
  let now = 5_000_000;
  const out: NarrationMessage[] = [];
  const agents = new Map<string, AgentConfig>([
    ['a', config('a', 'Scout', options.muted?.includes('a'))],
    ['b', config('b', 'Writer', options.muted?.includes('b'))],
  ]);
  const flags = { enabled: options.enabled ?? true };
  const narrator = new Narrator({
    broadcast: (m) => out.push(m),
    isEnabled: () => flags.enabled,
    getAgent: (id) => agents.get(id),
    now: () => now,
  });
  return { narrator, out, flags, advance: (ms: number) => (now += ms), agents };
}

function ev<K extends keyof AgentEventPayloads>(
  agentId: string,
  type: K,
  payload: AgentEventPayloads[K],
): AgentEvent {
  return { seq: 1, agentId, turnId: 't', ts: 1, type, payload } as AgentEvent;
}

const state = (taskTitle = 'Do the thing', filesWritten: string[] = []): AgentStateLite =>
  ({ taskTitle, filesWritten }) as AgentStateLite;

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

describe('Narrator', () => {
  it('broadcasts a done line with agent id, text, caption, urgency and the clock', () => {
    const { narrator, out } = setup();
    narrator.handleEvent(ev('a', 'turn_end', { reason: 'done' }), state('Fix it', ['x.ts']));
    expect(out).toEqual([
      {
        agentId: 'a',
        text: 'Done. I changed 1 file.',
        caption: 'Done. I changed 1 file.',
        urgent: false,
        ts: 5_000_000,
      },
    ]);
  });

  it('rate limits non-urgent lines to one per agent per 20 s but lets urgent lines through', () => {
    const { narrator, out, advance } = setup();
    narrator.handleEvent(ev('a', 'turn_end', { reason: 'done' }), state());
    advance(3000);
    narrator.handleEvent(ev('a', 'turn_end', { reason: 'done' }), state());
    expect(out).toHaveLength(1);
    advance(1000);
    narrator.handleEvent(ev('a', 'error', { message: 'x' }), state());
    narrator.handleEvent(
      ev('a', 'tool_request', {
        requestId: 'r',
        toolUseId: 'u',
        tool: 'Bash',
        kind: 'command',
        target: 'ls',
        workspace: 'C:/w',
        alwaysAllowKey: null,
      }),
      state(),
    );
    expect(out.map((m) => m.urgent)).toEqual([false, true, true]);
    advance(20_000);
    narrator.handleEvent(ev('a', 'turn_end', { reason: 'done' }), state());
    expect(out).toHaveLength(4);
    // another agent has its own window
    narrator.handleEvent(ev('b', 'turn_end', { reason: 'done' }), state());
    expect(out).toHaveLength(5);
  });

  it('never narrates idle or ordinary activity', () => {
    const { narrator, out } = setup();
    narrator.handleEvent(ev('a', 'thinking', {}), state());
    narrator.handleEvent(
      ev('a', 'tool_start', { toolUseId: 'u', tool: 'Read', kind: 'read' }),
      state(),
    );
    narrator.handleEvent(ev('a', 'turn_end', { reason: 'stopped' }), state());
    expect(out).toEqual([]);
  });

  it('says nothing while narration is off, and a muted agent stays silent', () => {
    const off = setup({ enabled: false });
    off.narrator.handleEvent(ev('a', 'error', { message: 'x' }), state());
    expect(off.out).toEqual([]);
    off.flags.enabled = true;
    off.narrator.handleEvent(ev('a', 'error', { message: 'x' }), state());
    expect(off.out).toHaveLength(1);

    const muted = setup({ muted: ['a'] });
    muted.narrator.handleEvent(ev('a', 'error', { message: 'x' }), state());
    muted.narrator.handleEvent(ev('b', 'error', { message: 'x' }), state());
    expect(muted.out.map((m) => m.agentId)).toEqual(['b']);
  });

  it('a line that was switched off does not use up the 20 s window', () => {
    const { narrator, out, flags } = setup({ enabled: false });
    narrator.handleEvent(ev('a', 'turn_end', { reason: 'done' }), state());
    flags.enabled = true;
    narrator.handleEvent(ev('a', 'turn_end', { reason: 'done' }), state());
    expect(out).toHaveLength(1);
  });

  it('handoffs: the sender says "Sending this to X" and the receiver "Got it from Y"', () => {
    const { narrator, out } = setup();
    narrator.handleHandoffs([handoff()]);
    narrator.handleHandoffs([handoff()]); // the same list again says nothing
    narrator.handleHandoffs([handoff({ status: 'started' })]);
    expect(out.map((m) => [m.agentId, m.text])).toEqual([
      ['a', 'Sending this to Writer.'],
      ['b', 'Got it from Scout.'],
    ]);
  });

  it('handoff lines obey the rate limit and the mute', () => {
    const { narrator, out } = setup({ muted: ['b'] });
    narrator.handleHandoffs([handoff({ status: 'started' })]);
    expect(out.map((m) => m.agentId)).toEqual(['a']); // Writer is muted
    narrator.handleHandoffs([handoff({ id: 'h2' })]); // Scout spoke less than 20 s ago
    expect(out).toHaveLength(1);
  });

  it('ignores handoffs of agents that no longer exist', () => {
    const { narrator, out, agents } = setup();
    agents.delete('b');
    narrator.handleHandoffs([handoff()]);
    expect(out).toEqual([]);
  });
});
