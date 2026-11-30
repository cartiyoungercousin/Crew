// The reaction director

import {
  ReactionScheduler,
  ReactionTracker,
  needsOwner,
  type DueReaction,
  type ReactionAgentView,
  type ReactionEvent,
  type ReactionGate,
  type ReactionKind,
} from '@shared/animationReactions';
import type { VisualState } from '@shared/agent';
import type { ReviewItem } from '@shared/review';
import type { Side } from './pose';

/** What the director needs from a character: the same few calls as the actor, so tests use fakes */
export interface ReactionActor {
  react(kind: ReactionKind, opts?: { side?: Side; duringTask?: boolean }): boolean;
  readonly isShown: boolean;
  readonly displayedVisual: VisualState;
}

export interface ReactionDirectorEnv {
  actor(agentId: string): ReactionActor | null;
  agent(agentId: string): ReactionAgentView | null;
  agents(): readonly ReactionAgentView[];
  reducedMotion(): boolean;
  // Focus mode is on: only the quiet reactions.
  focus(): boolean;
  nowMs(): number;
  wake?(): void;
  rng?: () => number;
  reviews?(listener: (list: readonly ReviewItem[]) => void): () => void;
}

export class ReactionDirector {
  private readonly tracker = new ReactionTracker();
  private readonly scheduler: ReactionScheduler;
  // Reviews seen not yet merged: only a review seen unmerged and then merged is news (the first
  // list is history).
  private readonly openReviews = new Set<string>();
  private readonly offReviews: (() => void) | null;
  private lastTick = -Infinity;

  constructor(private readonly env: ReactionDirectorEnv) {
    this.scheduler = new ReactionScheduler(env.rng);
    this.offReviews = env.reviews?.((list) => this.onReviews(list)) ?? null;
  }

  observe(agent: ReactionAgentView): void {
    for (const event of this.tracker.observe(agent, this.env.nowMs()))
      this.ask(agent.config.id, event);
  }

  update(): void {
    const nowMs = this.env.nowMs();
    if (nowMs - this.lastTick >= 1000) {
      this.lastTick = nowMs;
      for (const { agentId, event } of this.tracker.tick(this.env.agents(), nowMs)) {
        this.ask(agentId, event);
      }
    }
    if (this.scheduler.pending === 0) return;
    for (const due of this.scheduler.drain(nowMs / 1000, (id) => this.gateFor(id))) this.play(due);
  }

  private onReviews(list: readonly ReviewItem[]): void {
    for (const review of list) {
      const merged = review.mergedSha !== null && review.mergedSha !== undefined;
      if (!merged) {
        this.openReviews.add(review.id);
      } else if (this.openReviews.delete(review.id)) {
        this.ask(review.agentId, { kind: 'reviewMerged' });
      }
    }
  }

  // Hand-off animation: may these two high-five now (both on stage, both free to react, cooldowns
  // over)?
  canHighFive(carrierId: string, receiverId: string): boolean {
    const now = this.env.nowMs() / 1000;
    for (const id of [carrierId, receiverId]) {
      const gate = this.gateFor(id);
      if (!gate || !this.scheduler.canClaim(id, 'highFive', gate, now)) return false;
    }
    return carrierId !== receiverId;
  }

  highFive(carrierId: string, receiverId: string): boolean {
    if (!this.canHighFive(carrierId, receiverId)) return false;
    const now = this.env.nowMs() / 1000;
    const a = this.env.actor(carrierId);
    const b = this.env.actor(receiverId);
    if (!a || !b) return false;
    const gateA = this.gateFor(carrierId)!;
    const gateB = this.gateFor(receiverId)!;
    this.scheduler.claim(carrierId, 'highFive', 'handoffLanded', gateA, now);
    this.scheduler.claim(receiverId, 'highFive', 'handoffLanded', gateB, now);
    const first = a.react('highFive', { side: 'right', duringTask: true });
    const second = b.react('highFive', { side: 'left', duringTask: true });
    if (first || second) this.env.wake?.();
    return first || second;
  }

  fire(agentId: string, event: ReactionEvent): number {
    return this.ask(agentId, event);
  }

  react(
    agentId: string,
    kind: ReactionKind,
    opts?: { side?: Side; duringTask?: boolean },
  ): boolean {
    const ok = this.env.actor(agentId)?.react(kind, opts) ?? false;
    if (ok) this.env.wake?.();
    return ok;
  }

  forget(agentId: string): void {
    this.tracker.forget(agentId);
    this.scheduler.forget(agentId);
  }

  get pending(): number {
    return this.scheduler.pending;
  }

  dispose(): void {
    this.offReviews?.();
  }

  private gateFor(agentId: string): ReactionGate | null {
    const actor = this.env.actor(agentId);
    if (!actor || !actor.isShown) return null;
    const agent = this.env.agent(agentId);
    return {
      reducedMotion: this.env.reducedMotion(),
      focus: this.env.focus(),
      needsYou: (agent ? needsOwner(agent) : false) || actor.displayedVisual === 'needs_approval',
    };
  }

  private ask(agentId: string, event: ReactionEvent): number {
    const gate = this.gateFor(agentId);
    if (!gate) return 0;
    return this.scheduler.request(agentId, event, gate, this.env.nowMs() / 1000).length;
  }

  private play(due: DueReaction): void {
    const actor = this.env.actor(due.agentId);
    if (!actor) return;
    const ok = actor.react(due.kind);
    if (due.kind === 'highFive' && due.partnerId) {
      this.env.actor(due.partnerId)?.react('highFive', { side: 'left' });
    }
    if (ok) this.env.wake?.();
  }
}
