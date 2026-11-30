// The localhost server that terminal sessions' hook script (src/hook/externalHook.ts) talks to.

import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  EXTERNAL_ROUTE,
  isExternalEvent,
  type ExternalHookRequest,
  type ExternalReply,
} from '@shared/external';
import { bearerMatches, checkOriginAndHost, readBody } from '../approvals/localGuard';

export type ExternalHandler = (
  request: ExternalHookRequest,
  signal: AbortSignal,
) => Promise<ExternalReply>;

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const NONE: ExternalReply = { action: 'none' };

export interface ExternalServerOptions {
  handler: ExternalHandler;
  /** Port to listen on; 0 (the default) picks a free one */
  port?: number;
  token?: string;
}

export class ExternalSessionServer {
  readonly token: string;
  private readonly server: Server;
  private listening: Promise<number> | null = null;
  private portNumber = 0;

  constructor(private readonly options: ExternalServerOptions) {
    this.token = options.token ?? randomBytes(32).toString('hex');
    this.server = createServer((req, res) => void this.handle(req, res));
    this.server.requestTimeout = 0; // a permission answer may take minutes
    this.server.headersTimeout = 10_000;
    this.server.keepAliveTimeout = 2_000;
  }

  /** Start listening (idempotent). Binds to 127.0.0.1 and nothing else. Resolves to the port. */
  start(): Promise<number> {
    this.listening ??= new Promise<number>((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(this.options.port ?? 0, '127.0.0.1', () => {
        this.portNumber = (this.server.address() as AddressInfo).port;
        this.server.off('error', reject);
        resolve(this.portNumber);
      });
    });
    return this.listening;
  }

  get port(): number {
    return this.portNumber;
  }

  get isListening(): boolean {
    return this.server.listening;
  }

  close(): Promise<void> {
    return new Promise((resolve) => {
      if (!this.server.listening) return resolve();
      this.server.close(() => resolve());
      this.server.closeAllConnections();
    });
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const reply = (status: number, body: ExternalReply) => {
      if (res.writableEnded || res.destroyed) return;
      const text = JSON.stringify(body);
      res.writeHead(status, {
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(text),
        'cache-control': 'no-store',
      });
      res.end(text);
    };

    if (req.method !== 'POST' || req.url !== EXTERNAL_ROUTE) return reply(404, NONE);
    const origin = checkOriginAndHost(req.headers, this.portNumber);
    if (!origin.ok) return reply(origin.status, NONE);
    if (!bearerMatches(req.headers.authorization, this.token)) return reply(401, NONE);

    let request: ExternalHookRequest;
    try {
      request = parseRequest(await readBody(req, MAX_BODY_BYTES));
    } catch {
      return reply(400, NONE);
    }

    const abort = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) abort.abort();
    });
    let answer: ExternalReply;
    try {
      answer = await this.options.handler(request, abort.signal);
    } catch {
      answer = NONE;
    }
    reply(200, answer);
  }
}

function parseRequest(text: string): ExternalHookRequest {
  const value: unknown = JSON.parse(text);
  if (typeof value !== 'object' || value === null) throw new Error('Body must be an object.');
  const { event, payload } = value as Record<string, unknown>;
  if (!isExternalEvent(event)) throw new Error('Unknown event.');
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new Error('Missing payload.');
  }
  return { event, payload: payload as Record<string, unknown> };
}
