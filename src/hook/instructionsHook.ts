export const INSTRUCTIONS_ENV = {
  url: 'CREW_INSTRUCTIONS_URL',
  token: 'CREW_HOOK_TOKEN',
  agentId: 'CREW_AGENT_ID',
  turnId: 'CREW_TURN_ID',
} as const;

export interface InstructionsHookDeps {
  env: Readonly<Record<string, string | undefined>>;
  readStdin: () => Promise<string>;
  // POST JSON; the answer is ignored. Should give up on its own after a few seconds.
  post: (url: string, headers: Record<string, string>, body: string) => Promise<unknown>;
}

export async function runInstructionsHook(deps: InstructionsHookDeps): Promise<void> {
  try {
    const url = deps.env[INSTRUCTIONS_ENV.url];
    const token = deps.env[INSTRUCTIONS_ENV.token];
    const agentId = deps.env[INSTRUCTIONS_ENV.agentId];
    const turnId = deps.env[INSTRUCTIONS_ENV.turnId];
    if (!url || !token || !agentId || !turnId) return;
    const hookInput: unknown = JSON.parse(await deps.readStdin());
    if (typeof hookInput !== 'object' || hookInput === null || Array.isArray(hookInput)) return;
    await deps.post(
      url,
      { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      JSON.stringify({ agentId, turnId, hookInput }),
    );
  } catch {
    // observation only: nothing to report
  }
}
