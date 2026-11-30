// what comes back after a message from the quick-chat bar

import type { AgentEvent } from '@shared/events';
import { replyPreview, type QuickReply } from '@shared/quickChat';

export const FOLLOW_TTL_MS = 60 * 60 * 1000;
// Replies shorter than this are not worth a toast of their own beside "done".
const NEEDS_YOU_MAX = 100;

interface Follow {
  name: string;
  since: number;
  turnId: string | null;
  text: string;
  streamed: string;
  error: string | null;
  askedAt: number | null;
}

export class QuickChatReplies {
  private readonly follows = new Map<string, Follow>();

  constructor(
    private readonly deliver: (reply: QuickReply) => void,
    private readonly now: () => number = Date.now,
  ) {}

  follow(agentId: string, name: string): void {
    this.sweep();
    this.follows.set(agentId, {
      name,
      since: this.now(),
      turnId: null,
      text: '',
      streamed: '',
      error: null,
      askedAt: null,
    });
  }

  forget(agentId: string): void {
    this.follows.delete(agentId);
  }

  fail(agentId: string, reason: string | null): void {
    const follow = this.follows.get(agentId);
    this.follows.delete(agentId);
    if (!follow || reason === null || reason.trim() === '') return;
    this.deliver({
      agentId,
      agentName: follow.name,
      kind: 'error',
      text: replyPreview(`Your message was not sent. ${reason}`),
      ts: this.now(),
    });
  }

  get following(): string[] {
    return [...this.follows.keys()];
  }

  handleEvent(event: AgentEvent): void {
    const follow = this.follows.get(event.agentId);
    if (!follow) return;
    // a subagent's own talk is not the reply
    if (event.parentId !== undefined) return;
    if (follow.turnId === null) {
      // the turn the user's message started: its first event is its turn_start
      if (event.type !== 'turn_start') return;
      follow.turnId = event.turnId;
    } else if (event.turnId !== follow.turnId) {
      return;
    }
    switch (event.type) {
      case 'message_delta':
        follow.streamed += event.payload.text;
        break;
      case 'message_done':
        follow.text = event.payload.text;
        follow.streamed = '';
        break;
      case 'error':
        follow.error = event.payload.message;
        break;
      case 'tool_request':
        // asked once per turn: it waits for the user whatever else happens
        if (follow.askedAt === null) {
          follow.askedAt = event.ts;
          const target = event.payload.target.replace(/\s+/g, ' ').trim();
          const text = `Wants to ${verbFor(event.payload.tool)}${target ? `: ${target}` : ''}`;
          this.deliver({
            agentId: event.agentId,
            agentName: follow.name,
            kind: 'needs_you',
            text: text.length > NEEDS_YOU_MAX ? `${text.slice(0, NEEDS_YOU_MAX - 1)}…` : text,
            ts: event.ts,
          });
        }
        break;
      case 'turn_end': {
        this.follows.delete(event.agentId);
        // the user stopped it, or refused a request: they know
        if (event.payload.reason === 'stopped' || event.payload.reason === 'denied') return;
        const text = replyPreview(follow.text !== '' ? follow.text : follow.streamed);
        if (event.payload.reason === 'error') {
          this.deliver({
            agentId: event.agentId,
            agentName: follow.name,
            kind: 'error',
            text: replyPreview(follow.error ?? 'Something went wrong.'),
            ts: event.ts,
          });
          return;
        }
        this.deliver({
          agentId: event.agentId,
          agentName: follow.name,
          kind: 'reply',
          text: text !== '' ? text : 'Done.',
          ts: event.ts,
        });
        break;
      }
      default:
        break;
    }
  }

  private sweep(): void {
    const cutoff = this.now() - FOLLOW_TTL_MS;
    for (const [id, f] of this.follows) if (f.since < cutoff) this.follows.delete(id);
  }
}

function verbFor(tool: string): string {
  switch (tool) {
    case 'Bash':
    case 'PowerShell':
      return 'run';
    case 'Edit':
    case 'Write':
    case 'NotebookEdit':
      return 'edit';
    case 'WebFetch':
    case 'WebSearch':
      return 'use the web';
    default:
      return `use ${tool}`;
  }
}
