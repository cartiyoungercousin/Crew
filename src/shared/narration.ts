import { baseName, hostOf, truncate } from './agentReducer';
import type { AgentEvent } from './events';
import type { Handoff } from './handoff';

/** What main broadcasts to both windows for every line that passed the rate limit */
export interface NarrationMessage {
  agentId: string;
  /** What is spoken: no backticks, no ellipsis marks */
  text: string;
  caption: string;
  urgent: boolean;
  ts: number;
}

// One line before it is addressed to an agent.
export interface NarrationLine {
  text: string;
  caption: string;
  urgent: boolean;
}

export const NARRATION_WINDOW_MS = 20_000;
// Longest command / file name that is read out (the rest is cut with an ellipsis).
export const MAX_SPOKEN_TARGET = 48;

export interface NarrationContext {
  taskTitle: string;
  /** Files written during the current turn */
  filesWritten: readonly string[];
}

export function speechText(caption: string): string {
  return caption
    .replace(/`/g, '')
    .replace(/…/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.?!,])/g, '$1')
    .trim();
}

function line(caption: string, urgent: boolean): NarrationLine {
  return { text: speechText(caption), caption, urgent };
}

/** A command or file name that fits in a spoken line */
function short(text: string): string {
  return truncate(text, MAX_SPOKEN_TARGET);
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

export function narrateEvent(event: AgentEvent, context: NarrationContext): NarrationLine | null {
  switch (event.type) {
    case 'turn_end': {
      if (event.payload.reason !== 'done') return null; // errors speak through their own event
      const count = context.filesWritten.length;
      if (count > 0) return line(`Done. I changed ${plural(count, 'file')}.`, false);
      const title = context.taskTitle.trim();
      return line(title ? `Finished: ${title.replace(/[.…]+$/, '')}.` : 'Done.', false);
    }
    case 'tool_request': {
      const { kind, tool, target } = event.payload;
      switch (kind) {
        case 'command':
          return line(target ? `Can I run \`${short(target)}\`?` : 'Can I run a command?', true);
        case 'edit':
          return line(
            target ? `I want to edit ${short(baseName(target))}.` : 'I want to edit a file.',
            true,
          );
        case 'read':
          return line(
            target ? `I want to read ${short(baseName(target))}.` : 'I want to read a file.',
            true,
          );
        case 'web': {
          const host = target ? hostOf(target) : null;
          return line(host ? `Can I fetch ${host}?` : 'Can I search the web?', true);
        }
        default:
          return line(`I need your approval to use ${short(tool)}.`, true);
      }
    }
    case 'error': {
      const { command, file } = event.payload;
      if (command) return line(`Command failed: \`${short(command)}\`.`, true);
      if (file) return line(`Hit an error in ${short(baseName(file))}.`, true);
      return line('I hit an error.', true);
    }
    default:
      return null;
  }
}

/** Said by the sender when a handoff leaves */
export function narrateHandoffSent(receiverName: string): NarrationLine {
  return line(`Sending this to ${short(receiverName)}.`, false);
}

/** Said by the receiver when the folder arrives */
export function narrateHandoffReceived(senderName: string): NarrationLine {
  return line(`Got it from ${short(senderName)}.`, false);
}

// what has already been said about one handoff.
export interface HandoffAnnounced {
  sent: boolean;
  received: boolean;
}

export interface HandoffTransition {
  type: 'sent' | 'received';
  handoff: Handoff;
}

export function diffHandoffs(
  announced: Map<string, HandoffAnnounced>,
  list: readonly Handoff[],
): HandoffTransition[] {
  const out: HandoffTransition[] = [];
  const present = new Set(list.map((h) => h.id));
  for (const id of [...announced.keys()]) if (!present.has(id)) announced.delete(id);

  for (const handoff of list) {
    if (handoff.kind === 'file') continue;
    let entry = announced.get(handoff.id);
    const dead = handoff.status === 'cancelled' || handoff.status === 'failed';
    if (!entry) {
      entry = { sent: dead, received: dead };
      announced.set(handoff.id, entry);
    }
    if (dead) {
      entry.sent = true;
      entry.received = true;
      continue;
    }
    if (!entry.sent) {
      entry.sent = true;
      out.push({ type: 'sent', handoff });
    }
    const arrived = handoff.status === 'queued' || handoff.status === 'started';
    if (arrived && !entry.received) {
      entry.received = true;
      out.push({ type: 'received', handoff });
    }
  }
  return out;
}

export class NarrationRateLimiter {
  private readonly last = new Map<string, number>();

  constructor(
    private readonly now: () => number,
    private readonly windowMs: number = NARRATION_WINDOW_MS,
  ) {}

  allow(agentId: string, urgent: boolean): boolean {
    if (urgent) return true;
    const now = this.now();
    const previous = this.last.get(agentId);
    if (previous !== undefined && now - previous < this.windowMs) return false;
    this.last.set(agentId, now);
    return true;
  }

  forget(agentId: string): void {
    this.last.delete(agentId);
  }
}
