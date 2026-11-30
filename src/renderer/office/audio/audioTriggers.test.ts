import { describe, expect, it } from 'vitest';
import type { AgentEvent } from '@shared/events';
import type { HandoffStatus } from '@shared/handoff';
import {
  diff,
  emptySnapshot,
  loopSources,
  nextLoopDelayMs,
  type AgentSnap,
  type AudioSnapshot,
  type Cue,
} from './audioTriggers';

const agent = (id: string, patch: Partial<AgentSnap> = {}): AgentSnap => ({
  id,
  visual: 'idle',
  busy: false,
  approvals: [],
  subagents: [],
  toolUseId: null,
  toolKind: null,
  walking: null,
  ...patch,
});

const snap = (agents: AgentSnap[], handoffs: [string, HandoffStatus][] = []): AudioSnapshot => ({
  agents: new Map(agents.map((a) => [a.id, a])),
  handoffs: new Map(handoffs),
});

const events = (cues: Cue[]) =>
  cues.filter((c): c is Extract<Cue, { type: 'play' }> => c.type === 'play').map((c) => c.event);

const delta = (agentId: string): AgentEvent => ({
  seq: 1,
  agentId,
  turnId: 't',
  ts: 0,
  type: 'message_delta',
  payload: { text: 'hi' },
});

const resolved = (
  agentId: string,
  requestId: string,
  decision: 'allow_once' | 'deny' | 'always_allow',
): AgentEvent => ({
  seq: 2,
  agentId,
  turnId: 't',
  ts: 0,
  type: 'approval_resolved',
  payload: { requestId, decision },
});

describe('audioTriggers: an approval answered', () => {
  const waiting = snap([agent('a', { busy: true, visual: 'needs_approval', approvals: ['r1'] })]);
  const answered = snap([agent('a', { busy: true, visual: 'editing' })]);

  it('an allow (once or always) gets the short rising reply, a deny the soft step down; the music dip ends', () => {
    expect(diff(waiting, answered, resolved('a', 'r1', 'allow_once'))).toEqual([
      { type: 'play', event: 'approvalAllow', agentId: 'a' },
      { type: 'attention', on: false },
    ]);
    expect(events(diff(waiting, answered, resolved('a', 'r1', 'always_allow')))).toEqual([
      'approvalAllow',
    ]);
    expect(events(diff(waiting, answered, resolved('a', 'r1', 'deny')))).toEqual(['approvalDeny']);
  });

  it('says nothing when no card was waiting (a stored rule) or the approval went away without an answer (the turn stopped)', () => {
    const idle = snap([agent('a', { busy: true, visual: 'editing' })]);
    expect(events(diff(idle, answered, resolved('a', 'r9', 'allow_once')))).toEqual([]);
    expect(events(diff(waiting, answered, null))).toEqual([]);
    // an answer for another agent's request is not this agent's
    expect(events(diff(waiting, answered, resolved('b', 'r1', 'allow_once')))).toEqual([]);
  });
});

describe('audioTriggers.diff', () => {
  it('makes no sound for agents that were already there (first snapshot, new agent)', () => {
    const next = snap([agent('a', { visual: 'done', approvals: ['r1'], subagents: ['s1'] })]);
    expect(diff(emptySnapshot(), next)).toEqual([{ type: 'attention', on: true }]);
    // Only the music dip: no knock, chime or pop for state that merely loaded.
    expect(events(diff(emptySnapshot(), next))).toEqual([]);
  });

  it('a new pending approval: knock (x2 by audio.json), approval stinger, attentive dip on', () => {
    const prev = snap([agent('a', { busy: true, visual: 'editing' })]);
    const next = snap([agent('a', { busy: true, visual: 'needs_approval', approvals: ['r1'] })]);
    const cues = diff(prev, next);
    expect(cues).toEqual([
      { type: 'play', event: 'approvalKnock', agentId: 'a' },
      { type: 'play', event: 'stingerApproval', agentId: 'a' },
      { type: 'attention', on: true },
    ]);
  });

  it('the dip ends when the last approval is answered, with no sound', () => {
    const prev = snap([agent('a', { approvals: ['r1'] }), agent('b', { approvals: ['r2'] })]);
    const half = snap([agent('a', { approvals: ['r1'] }), agent('b')]);
    expect(diff(prev, half)).toEqual([]);
    const none = snap([agent('a'), agent('b')]);
    expect(diff(half, none)).toEqual([{ type: 'attention', on: false }]);
  });

  it('a second approval on another agent knocks again but does not re-trigger the dip', () => {
    const prev = snap([agent('a', { approvals: ['r1'] }), agent('b')]);
    const next = snap([agent('a', { approvals: ['r1'] }), agent('b', { approvals: ['r2'] })]);
    expect(events(diff(prev, next))).toEqual(['approvalKnock', 'stingerApproval']);
    expect(diff(prev, next).some((c) => c.type === 'attention')).toBe(false);
  });

  it('a replay (an old reply shown for a session Crew just looked at) makes no sound', () => {
    const prev = snap([agent('a', { busy: true, visual: 'thinking' })]);
    const next = snap([agent('a', { busy: false, visual: 'done' })]);
    const replayEnd = {
      type: 'turn_end',
      agentId: 'a',
      turnId: 'a:t1',
      seq: 1,
      ts: 1,
      replay: true,
      payload: { reason: 'done' },
    } as AgentEvent;
    expect(diff(prev, next, replayEnd)).toEqual([]);
    expect(events(diff(prev, next))).toEqual(['doneChime', 'stingerDone']);
  });

  it('turn ended done: chime and done stinger', () => {
    const prev = snap([agent('a', { busy: true, visual: 'thinking' })]);
    const next = snap([agent('a', { busy: false, visual: 'done' })]);
    expect(events(diff(prev, next))).toEqual(['doneChime', 'stingerDone']);
  });

  it('error: thud and error stinger', () => {
    const prev = snap([agent('a', { busy: true, visual: 'running' })]);
    const next = snap([agent('a', { busy: true, visual: 'error' })]);
    expect(events(diff(prev, next))).toEqual(['errorThud', 'stingerError']);
  });

  it('blocked, stopped and ordinary state changes stay quiet', () => {
    const prev = snap([agent('a', { busy: true, visual: 'thinking' })]);
    expect(diff(prev, snap([agent('a', { busy: false, visual: 'blocked' })]))).toEqual([]);
    expect(diff(prev, snap([agent('a', { busy: false, visual: 'idle' })]))).toEqual([]);
    expect(diff(prev, snap([agent('a', { busy: true, visual: 'web' })]))).toEqual([]);
  });

  it('a new subagent: pop (once per new subagent event)', () => {
    const prev = snap([agent('a', { visual: 'subagent' })]);
    const next = snap([agent('a', { visual: 'subagent', subagents: ['s1'] })]);
    expect(events(diff(prev, next))).toEqual(['subagentPop']);
    // finishing one makes no sound
    expect(diff(next, prev)).toEqual([]);
  });

  it('a handoff starting: the handoff event (paper + whoosh), nothing for the music', () => {
    const prev = snap([agent('a'), agent('b')]);
    const next = snap([agent('a'), agent('b')], [['h1', 'carrying']]);
    const cues = diff(prev, next);
    expect(cues).toEqual([{ type: 'play', event: 'handoff' }]);
    // Later status changes of the same handoff are silent
    expect(diff(next, snap([agent('a'), agent('b')], [['h1', 'queued']]))).toEqual([]);
    expect(diff(next, snap([agent('a'), agent('b')], [['h1', 'started']]))).toEqual([]);
  });

  it('a handoff that already finished when first seen is history, not news', () => {
    const next = snap([agent('a')], [['old', 'delivered']]);
    expect(diff(snap([agent('a')]), next)).toEqual([]);
  });

  it('a stream chunk: stream pop for that agent only', () => {
    const state = snap([agent('a', { busy: true }), agent('b', { busy: true })]);
    expect(diff(state, state, delta('a'))).toEqual([
      { type: 'play', event: 'streamPop', agentId: 'a' },
    ]);
  });

  it('a command starting: clunk, once per tool use', () => {
    const base = agent('a', { busy: true, visual: 'running' });
    const prev = snap([base]);
    const next = snap([{ ...base, toolUseId: 't1', toolKind: 'command' }]);
    expect(events(diff(prev, next))).toEqual(['commandClunk']);
    expect(diff(next, next)).toEqual([]);
    const other = snap([{ ...base, toolUseId: 't2', toolKind: 'command' }]);
    expect(events(diff(next, other))).toEqual(['commandClunk']);
    // A read tool is not a command.
    const read = snap([{ ...base, toolUseId: 't3', toolKind: 'read' }]);
    expect(diff(prev, read)).toEqual([]);
  });

  it('sitting: chair creak when a turn starts (no walking info), or when the walk ends', () => {
    const prev = snap([agent('a')]);
    const next = snap([agent('a', { busy: true, visual: 'thinking' })]);
    expect(events(diff(prev, next))).toEqual(['chairCreak']);

    const walking = snap([agent('a', { busy: true, walking: true })]);
    const arrived = snap([agent('a', { busy: true, walking: false })]);
    // With walking info the creak waits for the end of the walk, not the start of the turn
    expect(diff(snap([agent('a', { walking: false })]), walking)).toEqual([]);
    expect(events(diff(walking, arrived))).toEqual(['chairCreak']);
  });

  it('repeating an identical snapshot gives no cues (no duplicates)', () => {
    const state = snap(
      [
        agent('a', { busy: true, visual: 'needs_approval', approvals: ['r1'] }),
        agent('b', { visual: 'done', subagents: ['s1'] }),
        agent('c', { visual: 'error', toolUseId: 't', toolKind: 'command' }),
      ],
      [['h1', 'carrying']],
    );
    expect(diff(state, state)).toEqual([]);
    // same content in fresh objects, as after a resync:
    const copy = snap(
      [
        agent('a', { busy: true, visual: 'needs_approval', approvals: ['r1'] }),
        agent('b', { visual: 'done', subagents: ['s1'] }),
        agent('c', { visual: 'error', toolUseId: 't', toolKind: 'command' }),
      ],
      [['h1', 'carrying']],
    );
    expect(diff(state, copy)).toEqual([]);
  });

  it('plays each cue once over a whole demo-like sequence', () => {
    const steps: AudioSnapshot[] = [
      snap([agent('a')]),
      snap([agent('a', { busy: true, visual: 'thinking' })]),
      snap([agent('a', { busy: true, visual: 'editing' })]),
      snap([agent('a', { busy: true, visual: 'needs_approval', approvals: ['r1'] })]),
      snap([agent('a', { busy: true, visual: 'needs_approval', approvals: ['r1'] })]), // repeat
      snap([agent('a', { busy: true, visual: 'running' })]),
      snap([agent('a', { busy: true, visual: 'error' })]),
      snap([agent('a', { busy: true, visual: 'error' })]), // repeat
      snap([agent('a', { busy: false, visual: 'done' })]),
      snap([agent('a', { busy: false, visual: 'done' })]), // repeat
    ];
    const played: string[] = [];
    for (let i = 1; i < steps.length; i++) played.push(...events(diff(steps[i - 1]!, steps[i]!)));
    expect(played).toEqual([
      'chairCreak',
      'approvalKnock',
      'stingerApproval',
      'errorThud',
      'stingerError',
      'doneChime',
      'stingerDone',
    ]);
  });
});

describe('loopSources (state-driven character sounds)', () => {
  it('typing while editing, page flips while reading, footsteps while walking', () => {
    const sources = loopSources(
      snap([
        agent('a', { visual: 'editing', busy: true }),
        agent('b', { visual: 'reading', busy: true }),
        agent('c', { visual: 'idle', walking: true }),
        agent('d', { visual: 'thinking', busy: true }),
      ]),
    );
    expect(sources).toEqual([
      { agentId: 'a', kind: 'keyboard', group: 'typing' },
      { agentId: 'b', kind: 'pageFlip' },
      { agentId: 'c', kind: 'footstepWood', group: 'footstep' },
    ]);
  });

  it('is quiet while waiting for the owner and when the office does not report walking', () => {
    expect(
      loopSources(snap([agent('a', { visual: 'editing', busy: true, approvals: ['r'] })])),
    ).toEqual([]);
    expect(loopSources(snap([agent('a', { walking: null })]))).toEqual([]);
  });

  it('paces typing in bursts, pages slowly and steps like a walk', () => {
    for (let i = 0; i <= 20; i++) {
      const r = i / 20;
      expect(nextLoopDelayMs('footstepWood', () => r)).toBeGreaterThanOrEqual(330);
      expect(nextLoopDelayMs('footstepWood', () => r)).toBeLessThanOrEqual(400);
      expect(nextLoopDelayMs('pageFlip', () => r)).toBeGreaterThanOrEqual(1500);
      expect(nextLoopDelayMs('keyboard', () => r)).toBeGreaterThan(80);
      expect(nextLoopDelayMs('keyboard', () => r)).toBeLessThan(950);
    }
  });
});
