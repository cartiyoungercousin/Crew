export const HOOK_ROUTE = '/hook';
// The observation-only InstructionsLoaded hook posts here (src/hook/instructionsHook.ts).
export const INSTRUCTIONS_ROUTE = '/instructions';

// Environment variables the adapter sets on the CLI child; the hook script inherits them.
export const HOOK_ENV = {
  url: 'CREW_HOOK_URL',
  token: 'CREW_HOOK_TOKEN',
  agentId: 'CREW_AGENT_ID',
  turnId: 'CREW_TURN_ID',
} as const;

export const INSTRUCTIONS_ENV_URL = 'CREW_INSTRUCTIONS_URL';

export interface HookRequest {
  agentId: string;
  turnId: string;
  hookInput: Record<string, unknown>;
}

export interface HookDecision {
  decision: 'allow' | 'deny';
  reason: string;
}

export interface HookAnswer {
  decision: 'allow' | 'deny' | 'none';
  reason: string;
}
