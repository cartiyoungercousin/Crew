import type { AgentStateLite, VisualState } from '@shared/agent';
import type { AgentEvent, ToolKind } from '@shared/events';
import type { HandoffStatus } from '@shared/handoff';
import type { BedGroup } from './limiter';

export interface AgentSnap {
  id: string;
  visual: VisualState;
  busy: boolean;
  // Request ids of the approvals waiting for the user.
  approvals: readonly string[];
  // Ids of the active subagents.
  subagents: readonly string[];
  toolUseId: string | null;
  toolKind: ToolKind | null;
  walking: boolean | null;
}

export interface AudioSnapshot {
  agents: ReadonlyMap<string, AgentSnap>;
  handoffs: ReadonlyMap<string, HandoffStatus>;
}

export type Cue =
  | { type: 'play'; event: string; agentId?: string }
  // The music dips (or comes back) because an approval is waiting (or the last one was answered).
  | { type: 'attention'; on: boolean };

export function emptySnapshot(): AudioSnapshot {
  return { agents: new Map(), handoffs: new Map() };
}

export function snapAgent(agent: AgentStateLite, walking: boolean | null = null): AgentSnap {
  return {
    id: agent.config.id,
    visual: agent.visual,
    busy: agent.busy,
    approvals: agent.pendingApprovals.map((a) => a.requestId),
    subagents: agent.subagents.map((s) => s.id),
    toolUseId: agent.activeTool?.toolUseId ?? null,
    toolKind: agent.activeTool?.kind ?? null,
    walking,
  };
}

/** handoffs that are over make no sound when first seen (a replay of old history) */
const TERMINAL: readonly HandoffStatus[] = ['started', 'delivered', 'cancelled', 'failed'];

function play(event: string, agentId?: string): Cue {
  return agentId === undefined ? { type: 'play', event } : { type: 'play', event, agentId };
}

export function diffAgent(
  prev: AgentSnap | undefined,
  next: AgentSnap,
  event: AgentEvent | null = null,
): Cue[] {
  const cues: Cue[] = [];
  const id = next.id;

  // Stream chunks: a very quiet pop per chunk (the limiter throttles it).
  if (event?.type === 'message_delta') cues.push(play('streamPop', id));

  if (!prev) return cues;

  // Needs approval: knock x2 (audio.json repeat) and a gentle stinger. No alarm.
  if (next.approvals.some((r) => !prev.approvals.includes(r))) {
    cues.push(play('approvalKnock', id), play('stingerApproval', id));
  }

  // A waiting approval was answered (on the card, the desk-mode bubble or in the house)
  if (
    event?.type === 'approval_resolved' &&
    prev.approvals.includes(event.payload.requestId) &&
    !next.approvals.includes(event.payload.requestId)
  ) {
    cues.push(play(event.payload.decision === 'deny' ? 'approvalDeny' : 'approvalAllow', id));
  }

  // Turn ended well: chime + stinger.
  if (next.visual === 'done' && prev.visual !== 'done') {
    cues.push(play('doneChime', id), play('stingerDone', id));
  }

  // Error: soft thud + low stinger
  if (next.visual === 'error' && prev.visual !== 'error') {
    cues.push(play('errorThud', id), play('stingerError', id));
  }

  // A subagent appeared: pop.
  if (next.subagents.some((s) => !prev.subagents.includes(s))) cues.push(play('subagentPop', id));

  // A command started: big-button clunk
  if (next.toolKind === 'command' && next.toolUseId !== null && next.toolUseId !== prev.toolUseId) {
    cues.push(play('commandClunk', id));
  }

  // sitting down at the desk
  const sat =
    next.walking === null
      ? !prev.busy && next.busy
      : prev.walking === true && next.walking === false && next.busy;
  if (sat) cues.push(play('chairCreak', id));

  return cues;
}

export function diffHandoffs(
  prev: ReadonlyMap<string, HandoffStatus>,
  next: ReadonlyMap<string, HandoffStatus>,
): Cue[] {
  const cues: Cue[] = [];
  for (const [id, status] of next) {
    if (!prev.has(id) && !TERMINAL.includes(status)) cues.push(play('handoff'));
  }
  return cues;
}

function pendingCount(snapshot: AudioSnapshot): number {
  let n = 0;
  for (const a of snapshot.agents.values()) n += a.approvals.length;
  return n;
}

export function diff(
  prev: AudioSnapshot,
  next: AudioSnapshot,
  event: AgentEvent | null = null,
): Cue[] {
  const cues: Cue[] = [];
  for (const [id, snap] of next.agents) {
    const agentEvent = event && event.agentId === id ? event : null;
    cues.push(...diffAgent(prev.agents.get(id), snap, agentEvent));
  }
  cues.push(...diffHandoffs(prev.handoffs, next.handoffs));
  const before = pendingCount(prev) > 0;
  const after = pendingCount(next) > 0;
  if (before !== after) cues.push({ type: 'attention', on: after });
  return cues;
}

export type LoopKind = 'keyboard' | 'pageFlip' | 'footstepWood';

export interface LoopSource {
  agentId: string;
  // The sound event to repeat (also the loop's kind).
  kind: LoopKind;
  group?: BedGroup;
}

// who is making a continuous sound right now: typing while editing, pages while reading, steps
// while walking
export function loopSources(snapshot: AudioSnapshot): LoopSource[] {
  const out: LoopSource[] = [];
  for (const a of snapshot.agents.values()) {
    if (a.approvals.length > 0) continue; // waiting for the user: hands off the keyboard
    if (a.walking === true) out.push({ agentId: a.id, kind: 'footstepWood', group: 'footstep' });
    else if (a.visual === 'editing') out.push({ agentId: a.id, kind: 'keyboard', group: 'typing' });
    else if (a.visual === 'reading') out.push({ agentId: a.id, kind: 'pageFlip' });
  }
  return out;
}

// Wait before the next sound of a loop (typing comes in bursts, steps keep a walking pace).
export function nextLoopDelayMs(kind: LoopKind, rng: () => number): number {
  switch (kind) {
    case 'keyboard':
      return rng() < 0.12 ? 450 + rng() * 450 : 95 + rng() * 140;
    case 'pageFlip':
      return 1500 + rng() * 1500;
    case 'footstepWood':
      return 330 + rng() * 70;
  }
}
