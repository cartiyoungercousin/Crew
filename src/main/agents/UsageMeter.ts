import type { TokenUsage } from '@shared/events';
import { logError } from '../log';

export interface UsageSnapshot {
  userTurns: number;
  appInitiatedCalls: number;
}

export interface AgentUsage extends TokenUsage {
  turns: number;
}

const NO_USAGE: AgentUsage = { turns: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };

export class UsageMeter {
  private userTurns = 0;
  private appInitiatedCalls = 0;
  private readonly perAgent = new Map<string, AgentUsage>();

  constructor(private readonly onChange: (snapshot: UsageSnapshot) => void = () => {}) {}

  snapshot(): UsageSnapshot {
    return { userTurns: this.userTurns, appInitiatedCalls: this.appInitiatedCalls };
  }

  forAgent(agentId: string): AgentUsage {
    return { ...(this.perAgent.get(agentId) ?? NO_USAGE) };
  }

  recordUserTurn(agentId: string): void {
    this.userTurns += 1;
    this.update(agentId, (u) => ({ ...u, turns: u.turns + 1 }));
    this.onChange(this.snapshot());
  }

  recordAppInitiatedCall(agentId: string, detail: string): void {
    this.appInitiatedCalls += 1;
    logError(`blocked an app-initiated agent turn for ${agentId}: ${detail}`);
    this.onChange(this.snapshot());
  }

  recordTokens(agentId: string, usage: TokenUsage): void {
    this.update(agentId, (u) => ({
      ...u,
      input: u.input + usage.input,
      cacheRead: u.cacheRead + usage.cacheRead,
      cacheWrite: u.cacheWrite + usage.cacheWrite,
      output: u.output + usage.output,
    }));
  }

  private update(agentId: string, fn: (usage: AgentUsage) => AgentUsage): void {
    this.perAgent.set(agentId, fn(this.forAgent(agentId)));
  }
}
