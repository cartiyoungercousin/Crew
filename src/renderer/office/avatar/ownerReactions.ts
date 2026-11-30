// The user's own actions become short reactions of the user's avatar.

import type { OwnerAction } from '@shared/ownerAction';
import { bubbleTextFor } from './bubbleText';

export type Gesture = 'wave' | 'thumbsUp' | 'hold' | 'clap';

export type Reaction =
  | { kind: 'visit'; agentId: string; text: string }
  | { kind: 'gesture'; gesture: Gesture; towardId: string | null }
  | { kind: 'pin'; workflowId: string };

export interface ReactionContext {
  reducedMotion: boolean;
  knownAgent(agentId: string): boolean;
}

// The reaction one action asks for, before the queue's own rules (null = none).
export function reactionFor(action: OwnerAction, ctx: ReactionContext): Reaction | null {
  switch (action.type) {
    case 'message':
      if (!ctx.knownAgent(action.agentId)) return null;
      return ctx.reducedMotion
        ? { kind: 'gesture', gesture: 'wave', towardId: action.agentId }
        : { kind: 'visit', agentId: action.agentId, text: bubbleTextFor(action.text) };
    case 'allow':
      return ctx.knownAgent(action.agentId)
        ? { kind: 'gesture', gesture: 'thumbsUp', towardId: action.agentId }
        : null;
    case 'deny':
      return ctx.knownAgent(action.agentId)
        ? { kind: 'gesture', gesture: 'hold', towardId: action.agentId }
        : null;
    case 'broadcast':
      return action.agentIds.length > 0
        ? { kind: 'gesture', gesture: 'clap', towardId: null }
        : null;
    case 'workflow':
      return ctx.reducedMotion
        ? { kind: 'gesture', gesture: 'thumbsUp', towardId: null }
        : { kind: 'pin', workflowId: action.workflowId };
    case 'handoff':
      return null;
  }
}

export const MAX_QUEUED_TRIPS = 3;
export const MAX_QUEUED_GESTURES = 2;

export interface AvatarBusy {
  /** on its feet and going somewhere (a visit, a pin, a carry), or about to be */
  travelling: boolean;
}

export class OwnerReactionQueue {
  private readonly items: Reaction[] = [];

  get length(): number {
    return this.items.length;
  }

  peek(): Reaction | null {
    return this.items[0] ?? null;
  }

  /** The next reaction to play (removed from the queue), or null */
  take(): Reaction | null {
    return this.items.shift() ?? null;
  }

  clear(): void {
    this.items.length = 0;
  }

  push(reaction: Reaction, busy: AvatarBusy): void {
    if (reaction.kind === 'gesture') {
      this.addGesture(reaction);
      return;
    }
    if (reaction.kind === 'visit') {
      const same = this.items.findIndex(
        (r) => r.kind === 'visit' && r.agentId === reaction.agentId,
      );
      if (same >= 0) {
        this.items[same] = reaction;
        return;
      }
    }
    const tripsQueued = this.items.filter((r) => r.kind !== 'gesture').length;
    if (busy.travelling || tripsQueued >= MAX_QUEUED_TRIPS) {
      if (reaction.kind === 'visit') {
        this.addGesture({ kind: 'gesture', gesture: 'wave', towardId: reaction.agentId });
      } else {
        this.addGesture({ kind: 'gesture', gesture: 'thumbsUp', towardId: null });
      }
      return;
    }
    this.items.push(reaction);
  }

  private addGesture(g: Reaction & { kind: 'gesture' }): void {
    // the same gesture toward the same agent twice in a row is one gesture
    const last = this.items[this.items.length - 1];
    if (
      last &&
      last.kind === 'gesture' &&
      last.gesture === g.gesture &&
      last.towardId === g.towardId
    )
      return;
    this.items.push(g);
    const gestures = this.items.filter((r) => r.kind === 'gesture');
    if (gestures.length > MAX_QUEUED_GESTURES) {
      const oldest = this.items.findIndex((r) => r.kind === 'gesture');
      if (oldest >= 0) this.items.splice(oldest, 1);
    }
  }
}
