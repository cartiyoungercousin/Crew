import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  HOOK_ROUTE,
  INSTRUCTIONS_ROUTE,
  type HookAnswer,
  type HookDecision,
  type HookRequest,
} from '@shared/hook';
import { bearerMatches, checkOriginAndHost, readBody } from './localGuard';

export interface HookCall {
  // The CLI's PreToolUse hook input: tool_name, tool_input, tool_use_id, ...
  hookInput: Record<string, unknown>;
  signal: AbortSignal;
}

export type HookHandler = (call: HookCall) => Promise<HookDecision>;

/** Things a running turn only wants to hear about (they cannot allow, deny or hold anything up) */
export interface TurnObservers {
  instructionsLoaded?: (hookInput: Record<string, unknown>) => void;
  ownsSession?: (sessionId: string) => boolean;
}

const MAX_BODY_BYTES = 2 * 1024 * 1024;

export interface ApprovalServerOptions {
  port?: number;
  token?: string;
  // Told (for the log only) about a hook call that matched no running turn.
  onUnmatched?: (info: {
    agentId: string;
    turnId: string;
    sessionId: string;
    staleTurn: boolean;
  }) => void;
}

const deny = (reason: string): HookDecision => ({ decision: 'deny', reason });
const none = (reason: string): HookAnswer => ({ decision: 'none', reason });

export class ApprovalServer {
  readonly token: string;
  private readonly server: Server;
  private readonly turns = new Map<
    string,
    { turnId: string; handler: HookHandler; observers: TurnObservers }
  >();
  private listening: Promise<number> | null = null;
  private port = 0;

  constructor(private readonly options: ApprovalServerOptions = {}) {
    this.token = options.token ?? randomBytes(32).toString('hex');
    this.server = createServer((req, res) => void this.handle(req, res));
    this.server.requestTimeout = 0; // the response may take hours; there is no deadline
    this.server.headersTimeout = 30_000;
    this.server.keepAliveTimeout = 5_000;
  }

  start(): Promise<number> {
    this.listening ??= new Promise<number>((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(this.options.port ?? 0, '127.0.0.1', () => {
        this.port = (this.server.address() as AddressInfo).port;
        this.server.off('error', reject);
        resolve(this.port);
      });
    });
    return this.listening;
  }

  get url(): string {
    return `http://127.0.0.1:${this.port}${HOOK_ROUTE}`;
  }

  get instructionsUrl(): string {
    return `http://127.0.0.1:${this.port}${INSTRUCTIONS_ROUTE}`;
  }

  get isListening(): boolean {
    return this.server.listening;
  }

  registerTurn(
    agentId: string,
    turnId: string,
    handler: HookHandler,
    observers: TurnObservers = {},
  ): () => void {
    const entry = { turnId, handler, observers };
    this.turns.set(agentId, entry);
    return () => {
      if (this.turns.get(agentId) === entry) this.turns.delete(agentId);
    };
  }

  private turnOfSession(
    sessionId: unknown,
  ):
    | { agentId: string; entry: { turnId: string; handler: HookHandler; observers: TurnObservers } }
    | undefined {
    if (typeof sessionId !== 'string' || sessionId === '' || sessionId.length > 200)
      return undefined;
    for (const [agentId, entry] of this.turns) {
      try {
        if (entry.observers.ownsSession?.(sessionId)) return { agentId, entry };
      } catch {
        // an observer must never hurt a request
      }
    }
    return undefined;
  }

  close(): Promise<void> {
    this.turns.clear();
    return new Promise((resolve) => {
      if (!this.server.listening) return resolve();
      this.server.close(() => resolve());
      this.server.closeAllConnections();
    });
  }

  private async handleInstructions(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const end = (status: number) => {
      if (res.writableEnded || res.destroyed) return;
      res.writeHead(status, { 'content-length': 0, 'cache-control': 'no-store' });
      res.end();
    };
    const origin = checkOriginAndHost(req.headers, this.port);
    if (!origin.ok) return end(origin.status);
    if (!bearerMatches(req.headers.authorization, this.token)) return end(401);
    let request: HookRequest;
    try {
      request = parseRequest(await readBody(req, MAX_BODY_BYTES));
    } catch {
      return end(400);
    }
    const entry = this.turns.get(request.agentId);
    if (entry && entry.turnId === request.turnId) {
      try {
        entry.observers.instructionsLoaded?.(request.hookInput);
      } catch {
        // an observer must never hurt the turn
      }
    }
    end(204);
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const reply = (status: number, body: HookAnswer) => {
      if (res.writableEnded || res.destroyed) return;
      const text = JSON.stringify(body);
      res.writeHead(status, {
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(text),
        'cache-control': 'no-store',
      });
      res.end(text);
    };

    if (req.method === 'POST' && req.url === INSTRUCTIONS_ROUTE)
      return this.handleInstructions(req, res);
    if (req.method !== 'POST' || req.url !== HOOK_ROUTE) {
      return reply(404, deny('Not found.'));
    }
    const origin = checkOriginAndHost(req.headers, this.port);
    if (!origin.ok) return reply(origin.status, deny(origin.reason));
    if (!bearerMatches(req.headers.authorization, this.token)) {
      return reply(401, deny('Bad token.'));
    }

    let request: HookRequest;
    try {
      request = parseRequest(await readBody(req, MAX_BODY_BYTES));
    } catch (error) {
      return reply(400, deny(error instanceof Error ? error.message : 'Bad request.'));
    }

    // Which running turn is this call about?
    const named = this.turns.get(request.agentId);
    let agentId = request.agentId;
    let entry = named && named.turnId === request.turnId ? named : undefined;
    if (!entry) {
      const owner = this.turnOfSession(request.hookInput.session_id);
      if (owner && owner.agentId !== request.agentId) {
        agentId = owner.agentId;
        entry = owner.entry;
      } else {
        try {
          this.options.onUnmatched?.({
            agentId: request.agentId,
            turnId: request.turnId,
            sessionId: String(request.hookInput.session_id ?? ''),
            staleTurn: named !== undefined,
          });
        } catch {
          // logging must never hurt a request
        }
        return reply(200, none('Crew is not running a turn for this agent.'));
      }
    }

    // If the hook process dies while we wait, tell the handler so it can clean up
    const abort = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) abort.abort();
    });

    let decision: HookDecision;
    try {
      decision = await entry.handler({ hookInput: request.hookInput, signal: abort.signal });
    } catch {
      decision = deny('Crew could not decide this request.');
    }
    // the turn may have ended (or been replaced) while the user was deciding.
    if (this.turns.get(agentId) !== entry && decision.decision === 'allow') {
      decision = deny('The turn ended before this was approved.');
    }
    reply(200, decision);
  }
}

function parseRequest(text: string): HookRequest {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('Body is not JSON.');
  }
  if (typeof value !== 'object' || value === null) throw new Error('Body must be an object.');
  const { agentId, turnId, hookInput } = value as Record<string, unknown>;
  if (typeof agentId !== 'string' || agentId === '' || agentId.length > 200) {
    throw new Error('Missing agentId.');
  }
  if (typeof turnId !== 'string' || turnId === '' || turnId.length > 200) {
    throw new Error('Missing turnId.');
  }
  if (typeof hookInput !== 'object' || hookInput === null || Array.isArray(hookInput)) {
    throw new Error('Missing hookInput.');
  }
  return { agentId, turnId, hookInput: hookInput as Record<string, unknown> };
}
