// The timeline (UTILITY_PASS A8, the "what happened while I was away" list)

import type { AgentEvent, ApprovalDecision, TurnEndReason } from './events';
import { instructionFileName } from './instructions';
import { approvalSummary } from './monitor';

export type TimelineKind =
  | 'turn'
  | 'command'
  | 'file'
  | 'approval'
  | 'guard'
  | 'test'
  | 'error'
  | 'limit'
  | 'helper'
  | 'note'
  | 'context'
  | 'instructions'
  | 'call';

export type TimelineTone = 'neutral' | 'good' | 'warn' | 'bad';

export interface TimelineEntry {
  // Unique across app runs ("<ts>-<seq>": the sequence number alone restarts with every run).
  id: string;
  ts: number;
  agentId: string;
  kind: TimelineKind;
  tone: TimelineTone;
  text: string;
}

export const TIMELINE_CAPACITY = 300;

const clip = (text: string, max: number): string => {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
};

const firstLine = (text: string): string => text.split(/\r?\n/).find((l) => l.trim() !== '') ?? '';

const baseName = (path: string): string => {
  const trimmed = path.replace(/[\\/]+$/, '');
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return cut >= 0 ? trimmed.slice(cut + 1) || trimmed : trimmed;
};

const DECISION_TEXT: Readonly<Record<ApprovalDecision, string>> = {
  allow_once: 'You allowed',
  always_allow: 'You always allowed',
  deny: 'You denied',
};

const END_TEXT: Readonly<Record<TurnEndReason, { text: string; tone: TimelineTone }>> = {
  done: { text: 'Finished the turn', tone: 'good' },
  error: { text: 'The turn ended with an error', tone: 'bad' },
  denied: { text: 'The turn stopped after a denial', tone: 'warn' },
  stopped: { text: 'You stopped the turn', tone: 'neutral' },
};

export class TimelineLog {
  private list: TimelineEntry[] = [];
  private readonly asked = new Map<string, string>();
  private readonly capacity: number;

  constructor(capacity: number = TIMELINE_CAPACITY) {
    this.capacity = capacity;
  }

  /** Newest first */
  entries(): readonly TimelineEntry[] {
    return this.list;
  }

  forAgent(agentId: string): TimelineEntry[] {
    return this.list.filter((e) => e.agentId === agentId);
  }

  push(event: AgentEvent): TimelineEntry | null {
    const described = this.describe(event);
    if (!described) return null;
    const entry: TimelineEntry = {
      id: `${event.ts}-${event.seq}`,
      ts: event.ts,
      agentId: event.agentId,
      ...described,
    };
    if (this.list.some((e) => e.id === entry.id && e.agentId === entry.agentId)) return null;
    this.list = [entry, ...this.list].slice(0, this.capacity);
    return entry;
  }

  load(history: readonly TimelineEntry[]): void {
    const have = new Set(this.list.map((e) => `${e.agentId}|${e.id}`));
    const merged = [...this.list];
    for (const e of history) {
      const key = `${e.agentId}|${e.id}`;
      if (have.has(key)) continue;
      have.add(key);
      merged.push(e);
    }
    this.list = merged.sort((a, b) => b.ts - a.ts).slice(0, this.capacity);
  }

  forgetAgent(agentId: string): void {
    this.list = this.list.filter((e) => e.agentId !== agentId);
  }

  private describe(event: AgentEvent): Pick<TimelineEntry, 'kind' | 'tone' | 'text'> | null {
    // Subagent chatter stays out: the helper's start and end are enough
    if (event.parentId !== undefined && event.type !== 'subagent_start') return null;
    switch (event.type) {
      case 'turn_start':
        return {
          kind: 'turn',
          tone: 'neutral',
          text: `Started: ${clip(firstLine(event.payload.userMessage), 90) || 'a new turn'}`,
        };
      case 'tool_request': {
        const summary = approvalSummary(event.payload);
        this.asked.set(event.payload.requestId, summary);
        if (this.asked.size > 200) {
          const oldest = this.asked.keys().next().value;
          if (oldest !== undefined) this.asked.delete(oldest);
        }
        return { kind: 'approval', tone: 'warn', text: `Asked: ${summary}` };
      }
      case 'approval_resolved': {
        const summary = this.asked.get(event.payload.requestId);
        this.asked.delete(event.payload.requestId);
        const denied = event.payload.decision === 'deny';
        return {
          kind: 'approval',
          tone: denied ? 'warn' : 'neutral',
          text: `${DECISION_TEXT[event.payload.decision]}${summary ? `: ${summary}` : ''}`,
        };
      }
      case 'tool_start':
        if (event.payload.kind === 'command' && event.payload.target)
          return {
            kind: 'command',
            tone: 'neutral',
            text: `Ran ${clip(event.payload.target, 80)}`,
          };
        return null;
      case 'file_write':
        return { kind: 'file', tone: 'neutral', text: `Changed ${baseName(event.payload.path)}` };
      case 'test_result':
        return {
          kind: 'test',
          tone: event.payload.passed ? 'good' : 'bad',
          text: `${event.payload.passed ? 'Tests passed' : 'Tests failed'}: ${clip(event.payload.command, 60)}`,
        };
      case 'error':
        return { kind: 'error', tone: 'bad', text: `Error: ${clip(event.payload.message, 100)}` };
      case 'guard_block':
        return {
          kind: 'guard',
          tone: 'warn',
          text: `The guard stepped in: ${clip(event.payload.reason, 110)}`,
        };
      case 'usage_limit':
        return {
          kind: 'limit',
          tone: event.payload.status === 'rejected' ? 'bad' : 'warn',
          text:
            event.payload.status === 'rejected'
              ? 'Usage limit reached'
              : 'Close to the usage limit',
        };
      case 'instructions_loaded':
        return {
          kind: 'instructions',
          tone: 'neutral',
          text: `Read ${instructionFileName(event.payload.path)}${
            event.payload.memory ? ` (${event.payload.memory.toLowerCase()} instructions)` : ''
          }`,
        };
      case 'compaction':
        return event.payload.phase === 'end'
          ? { kind: 'context', tone: 'neutral', text: 'Context compacted' }
          : null;
      case 'subagent_start':
        return {
          kind: 'helper',
          tone: 'neutral',
          text: `Helper started: ${clip(event.payload.description, 70)}`,
        };
      case 'terminal_wait':
        return event.payload.waiting
          ? {
              kind: 'note',
              tone: 'warn',
              text: `Waits in its terminal: ${clip(event.payload.text, 90)}`,
            }
          : null;
      case 'note':
        return { kind: 'note', tone: 'neutral', text: clip(event.payload.text, 120) };
      case 'turn_end': {
        const end = END_TEXT[event.payload.reason];
        return { kind: 'turn', tone: end.tone, text: end.text };
      }
      default:
        return null;
    }
  }
}

/** "just now", "3 min ago", "2 h ago", "yesterday": how long ago an entry was */
export function agoText(ts: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - ts) / 1000));
  if (seconds < 10) return 'just now';
  if (seconds < 60) return `${seconds} s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return 'a day ago';
}
