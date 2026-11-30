import type { AgentConfig } from '@shared/agent';
import type { ApprovalDecision, RawAgentEvent } from '@shared/events';

export type EmitEvent = (event: RawAgentEvent) => void;

export interface AgentAdapter {
  send(input: { turnId: string; text: string }): void;
  approve(requestId: string, decision: ApprovalDecision): void;
  stop(): void;
  dispose(): void;
}

/** Builds the adapter for an agent. `emit` routes events into the manager. */
export type AdapterFactory = (agent: AgentConfig, emit: EmitEvent) => AgentAdapter;
