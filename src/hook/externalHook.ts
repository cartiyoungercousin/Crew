import type { EndpointInfo, ExternalHookRequest, ExternalReply } from '../shared/external';

// keep in sync with src/shared/external.ts (externalHook.test.ts checks this).
export const EXTERNAL_ROUTE = '/external';
export const ENDPOINT_FILE_ENV = 'CREW_ENDPOINT_FILE';

// How long a status event may take before we give up silently.
export const STATUS_TIMEOUT_MS = 300;
export const PERMISSION_HARD_CAP_MS = 11 * 60 * 1000;

export interface HttpReply {
  status: number;
  body: string;
}

export interface ExternalHookDeps {
  env: Readonly<Record<string, string | undefined>>;
  readStdin: () => Promise<string>;
  /** Read a text file; throws if it does not exist */
  readFile: (path: string) => string;
  // Is a process with this id running?
  pidAlive: (pid: number) => boolean;
  post: (
    url: string,
    headers: Record<string, string>,
    body: string,
    timeoutMs: number,
  ) => Promise<HttpReply>;
  /** Print to stdout */
  write: (text: string) => void;
}

// run the hook. Never throws; prints at most one JSON document.
export async function runExternalHook(deps: ExternalHookDeps): Promise<void> {
  const output = await decide(deps).catch(() => null);
  if (output === null) return;
  try {
    deps.write(output);
  } catch {
    // stdout closed: nothing more to do, and still no failure for the terminal session
  }
}

async function decide(deps: ExternalHookDeps): Promise<string | null> {
  let payload: unknown;
  try {
    payload = JSON.parse(await deps.readStdin());
  } catch {
    return null;
  }
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const event = (payload as Record<string, unknown>).hook_event_name;
  if (typeof event !== 'string' || event === '') return null;

  const endpoint = readEndpoint(deps);
  if (!endpoint) return null;

  const body: ExternalHookRequest = {
    event: event as ExternalHookRequest['event'],
    payload: payload as Record<string, unknown>,
  };
  let reply: HttpReply;
  try {
    reply = await deps.post(
      `http://127.0.0.1:${endpoint.port}${EXTERNAL_ROUTE}`,
      { 'content-type': 'application/json', authorization: `Bearer ${endpoint.token}` },
      JSON.stringify(body),
      event === 'PermissionRequest' ? PERMISSION_HARD_CAP_MS : STATUS_TIMEOUT_MS,
    );
  } catch {
    return null;
  }
  if (reply.status !== 200) return null;
  const answer = parseReply(reply.body);
  if (!answer) return null;
  return format(event, answer);
}

// The endpoint file, or null if it is missing, unreadable, malformed or left by a dead Crew.
function readEndpoint(deps: ExternalHookDeps): EndpointInfo | null {
  const path = deps.env[ENDPOINT_FILE_ENV];
  if (!path) return null;
  let info: unknown;
  try {
    info = JSON.parse(deps.readFile(path));
  } catch {
    return null;
  }
  if (typeof info !== 'object' || info === null) return null;
  const { port, token, pid, version } = info as Record<string, unknown>;
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  if (typeof token !== 'string' || token === '') return null;
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid < 1) return null;
  if (!deps.pidAlive(pid)) return null;
  return { port, token, pid, version: typeof version === 'string' ? version : '' };
}

function parseReply(body: string): ExternalReply | null {
  try {
    const value = JSON.parse(body) as Record<string, unknown>;
    const action = value.action;
    if (action !== 'none' && action !== 'allow' && action !== 'deny') return null;
    const reason = typeof value.reason === 'string' ? value.reason.slice(0, 500) : undefined;
    return {
      action,
      ...(reason !== undefined ? { reason } : {}),
      ...(value.owner === true ? { owner: true as const } : {}),
    };
  } catch {
    return null;
  }
}

export function format(event: string, answer: ExternalReply): string | null {
  if (event !== 'PermissionRequest' || answer.owner !== true) return null;
  if (answer.action === 'allow') {
    return JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } },
    });
  }
  if (answer.action === 'deny') {
    return JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PermissionRequest',
        decision: { behavior: 'deny', message: answer.reason || 'Denied in Crew.' },
      },
    });
  }
  return null;
}
