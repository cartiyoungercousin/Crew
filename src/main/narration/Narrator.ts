// The Narrator turns events the agents already emit

import type { AgentConfig, AgentStateLite } from '@shared/agent';
import type { AgentEvent } from '@shared/events';
import type { Handoff } from '@shared/handoff';
import {
  NarrationRateLimiter,
  diffHandoffs,
  narrateEvent,
  narrateHandoffReceived,
  narrateHandoffSent,
  type HandoffAnnounced,
  type NarrationLine,
  type NarrationMessage,
} from '@shared/narration';

export interface NarratorDeps {
  // Delivers one line to the windows.
  broadcast: (message: NarrationMessage) => void;
  isEnabled: () => boolean;
  getAgent: (agentId: string) => AgentConfig | undefined;
  // Injected clock (milliseconds).
  now: () => number;
}

export class Narrator {
  private readonly limiter: NarrationRateLimiter;
  private readonly announced = new Map<string, HandoffAnnounced>();

  constructor(private readonly deps: NarratorDeps) {
    this.limiter = new NarrationRateLimiter(deps.now);
  }

  handleEvent(event: AgentEvent, agent: AgentStateLite): void {
    const line = narrateEvent(event, {
      taskTitle: agent.taskTitle,
      filesWritten: agent.filesWritten,
    });
    if (line) this.say(event.agentId, line);
  }

  handleHandoffs(list: readonly Handoff[]): void {
    for (const transition of diffHandoffs(this.announced, list)) {
      const { handoff } = transition;
      if (transition.type === 'sent') {
        const receiver = this.deps.getAgent(handoff.to);
        if (receiver) this.say(handoff.from, narrateHandoffSent(receiver.name));
      } else {
        const sender = this.deps.getAgent(handoff.from);
        if (sender) this.say(handoff.to, narrateHandoffReceived(sender.name));
      }
    }
  }

  /** An agent was removed */
  forget(agentId: string): void {
    this.limiter.forget(agentId);
  }

  private say(agentId: string, line: NarrationLine): void {
    if (!this.deps.isEnabled()) return;
    const agent = this.deps.getAgent(agentId);
    if (!agent || agent.voiceMuted) return;
    if (!this.limiter.allow(agentId, line.urgent)) return;
    this.deps.broadcast({
      agentId,
      text: line.text,
      caption: line.caption,
      urgent: line.urgent,
      ts: this.deps.now(),
    });
  }
}
