import type { HookAnswer, HookRequest } from '../shared/hook';

// Keep in sync with src/shared/hook.ts (crewHook.test.ts checks this)
export const HOOK_ROUTE = '/hook';
export const ENV = {
  url: 'CREW_HOOK_URL',
  token: 'CREW_HOOK_TOKEN',
  agentId: 'CREW_AGENT_ID',
  turnId: 'CREW_TURN_ID',
} as const;

export interface HttpReply {
  status: number;
  body: string;
}

export interface HookDeps {
  env: Readonly<Record<string, string | undefined>>;
  readStdin: () => Promise<string>;
  /** POST JSON. Must not time out on its own: the user may take hours to answer */
  post: (url: string, headers: Record<string, string>, body: string) => Promise<HttpReply>;
  write: (text: string) => void;
}

// what the CLI expects on stdout for a PreToolUse hook.
export function cliDecision(decision: 'allow' | 'deny', reason: string): string {
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: decision,
      permissionDecisionReason: reason,
    },
  });
}

export async function runHook(deps: HookDeps): Promise<void> {
  const output = await decide(deps);
  if (output !== null) deps.write(output);
}

async function decide(deps: HookDeps): Promise<string | null> {
  try {
    const url = deps.env[ENV.url];
    const token = deps.env[ENV.token];
    const agentId = deps.env[ENV.agentId];
    const turnId = deps.env[ENV.turnId];
    if (!url || !token || !agentId || !turnId) return null; // not a process Crew started for a turn

    let hookInput: unknown;
    try {
      hookInput = JSON.parse(await deps.readStdin());
    } catch {
      return null;
    }
    if (typeof hookInput !== 'object' || hookInput === null || Array.isArray(hookInput)) {
      return null;
    }

    const request: HookRequest = {
      agentId,
      turnId,
      hookInput: hookInput as Record<string, unknown>,
    };
    let reply: HttpReply;
    try {
      reply = await deps.post(
        url,
        { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        JSON.stringify(request),
      );
    } catch {
      return null;
    }

    if (reply.status !== 200) return null;
    const answer = parseAnswer(reply.body);
    if (answer?.decision === 'allow') {
      return cliDecision('allow', answer.reason || 'Approved in Crew.');
    }
    if (answer?.decision === 'deny') return cliDecision('deny', answer.reason || 'Denied in Crew.');
    return null; // `none`, or anything we do not understand
  } catch {
    return null;
  }
}

function parseAnswer(body: string): HookAnswer | null {
  try {
    const value = JSON.parse(body) as Record<string, unknown>;
    if (value.decision !== 'allow' && value.decision !== 'deny' && value.decision !== 'none') {
      return null;
    }
    const reason = typeof value.reason === 'string' ? value.reason.slice(0, 500) : '';
    return { decision: value.decision, reason };
  } catch {
    return null;
  }
}
