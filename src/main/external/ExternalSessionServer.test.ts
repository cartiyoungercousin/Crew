import { request } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ExternalHookRequest, ExternalReply } from '@shared/external';
import { ApprovalServer } from '../approvals/ApprovalServer';
import { bearerMatches, checkOriginAndHost } from '../approvals/localGuard';
import { endpointPath, removeEndpointFile, writeEndpointFile } from './endpointFile';
import { ExternalSessionServer } from './ExternalSessionServer';

const TOKEN = 'secret-token';
let server: ExternalSessionServer;
let seen: ExternalHookRequest[];
let answer: () => Promise<ExternalReply>;

beforeEach(async () => {
  seen = [];
  answer = async () => ({ action: 'none' });
  server = new ExternalSessionServer({
    token: TOKEN,
    handler: async (req) => {
      seen.push(req);
      return answer();
    },
  });
  await server.start();
});
afterEach(() => server.close());

interface Options {
  method?: string;
  path?: string;
  headers?: Record<string, string | undefined>;
  body?: string;
  host?: string | null;
  origin?: string;
  token?: string | null;
}

function send(options: Options = {}): Promise<{ status: number; json: ExternalReply }> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    ...(options.token === null ? {} : { authorization: `Bearer ${options.token ?? TOKEN}` }),
  };
  if (options.host !== null) headers.host = options.host ?? `127.0.0.1:${server.port}`;
  if (options.origin !== undefined) headers.origin = options.origin;
  const body =
    options.body ??
    JSON.stringify({ event: 'Stop', payload: { session_id: 's1', hook_event_name: 'Stop' } });
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port: server.port,
        path: options.path ?? '/external',
        method: options.method ?? 'POST',
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            json: JSON.parse(Buffer.concat(chunks).toString('utf8')) as ExternalReply,
          }),
        );
      },
    );
    req.on('error', reject);
    req.end(options.method === 'GET' ? undefined : body);
  });
}

describe('ExternalSessionServer', () => {
  it('listens on 127.0.0.1 only', () => {
    expect(server.isListening).toBe(true);
    expect(server.port).toBeGreaterThan(0);
    // @ts-expect-error reading the private server to check where it listens
    expect(server.server.address()).toMatchObject({ address: '127.0.0.1', family: 'IPv4' });
  });

  it('hands a valid request to the handler and returns its answer', async () => {
    answer = async () => ({ action: 'allow' });
    const res = await send();
    expect(res).toEqual({ status: 200, json: { action: 'allow' } });
    expect(seen).toEqual([
      { event: 'Stop', payload: { session_id: 's1', hook_event_name: 'Stop' } },
    ]);
  });

  it("rejects any request that carries an Origin header (a web page in the owner's browser)", async () => {
    for (const origin of ['http://evil.example', 'null', 'http://127.0.0.1:' + server.port, '']) {
      const res = await send({ origin });
      expect(res.status).toBe(403);
      expect(res.json).toEqual({ action: 'none' });
    }
    expect(seen).toEqual([]);
  });

  it('rejects a Host that is not exactly 127.0.0.1:<port> (DNS rebinding)', async () => {
    for (const host of [
      'evil.example',
      `evil.example:${server.port}`,
      `localhost:${server.port}`,
      '127.0.0.1',
      `127.0.0.1:${server.port + 1}`,
      `[::1]:${server.port}`,
    ]) {
      const res = await send({ host }).catch(() => ({ status: 0 }));
      expect([400, 403, 0]).toContain(res.status);
    }
    expect(seen).toEqual([]);
  });

  it('requires the token', async () => {
    expect((await send({ token: null })).status).toBe(401);
    expect((await send({ token: 'wrong' })).status).toBe(401);
    expect((await send({ token: '' })).status).toBe(401);
    expect(seen).toEqual([]);
  });

  it('only answers POST /external', async () => {
    expect((await send({ method: 'GET' })).status).toBe(404);
    expect((await send({ path: '/hook' })).status).toBe(404);
    expect((await send({ path: '/' })).status).toBe(404);
    expect((await send({ method: 'PUT' })).status).toBe(404);
  });

  it('fails open on junk: 400 with action none, and the handler never sees it', async () => {
    for (const body of [
      'not json',
      '[]',
      'null',
      '{}',
      '{"event":"Nope","payload":{}}',
      '{"event":"Stop"}',
      '{"event":"Stop","payload":[]}',
    ]) {
      const res = await send({ body });
      expect(res).toEqual({ status: 400, json: { action: 'none' } });
    }
    expect(seen).toEqual([]);
  });

  it('a handler that throws still answers none', async () => {
    answer = async () => {
      throw new Error('boom');
    };
    expect(await send()).toEqual({ status: 200, json: { action: 'none' } });
  });

  it('closing the server drops a waiting hook (the script then fails open)', async () => {
    answer = () => new Promise(() => {});
    const pending = send().then(
      () => 'answered',
      () => 'dropped',
    );
    await new Promise((r) => setTimeout(r, 50));
    await server.close();
    expect(await pending).toBe('dropped');
  });

  it('tells the handler when the hook process goes away', async () => {
    let signal: AbortSignal | undefined;
    const aborted = new Promise<void>((resolve) => {
      server = new ExternalSessionServer({
        token: TOKEN,
        handler: (_req, s) => {
          signal = s;
          s.addEventListener('abort', () => resolve());
          return new Promise(() => {});
        },
      });
    });
    await server.start();
    const req = request({
      host: '127.0.0.1',
      port: server.port,
      path: '/external',
      method: 'POST',
      headers: { authorization: `Bearer ${TOKEN}`, host: `127.0.0.1:${server.port}` },
    });
    req.on('error', () => {});
    req.end(JSON.stringify({ event: 'Stop', payload: { session_id: 's' } }));
    await new Promise((r) => setTimeout(r, 50));
    req.destroy();
    await aborted;
    expect(signal?.aborted).toBe(true);
  });
});

describe('the shared local-server guard (UTILITY_PASS C3)', () => {
  it('checkOriginAndHost accepts only no-Origin + the exact Host', () => {
    expect(checkOriginAndHost({ host: '127.0.0.1:5000' }, 5000)).toEqual({ ok: true });
    expect(checkOriginAndHost({ host: '127.0.0.1:5000', origin: 'http://x' }, 5000)).toMatchObject({
      ok: false,
      status: 403,
    });
    expect(checkOriginAndHost({ host: 'localhost:5000' }, 5000)).toMatchObject({ ok: false });
    expect(checkOriginAndHost({}, 5000)).toMatchObject({ ok: false });
  });

  it('bearerMatches compares the whole token', () => {
    expect(bearerMatches('Bearer abc', 'abc')).toBe(true);
    expect(bearerMatches('Bearer abcd', 'abc')).toBe(false);
    expect(bearerMatches('abc', 'abc')).toBe(false);
    expect(bearerMatches(undefined, 'abc')).toBe(false);
  });

  it('the approval server follows the same rules', async () => {
    const approvals = new ApprovalServer({ token: TOKEN });
    await approvals.start();
    try {
      const port = Number(new URL(approvals.url).port);
      const raw = (extra: Record<string, string>) =>
        new Promise<number>((resolve, reject) => {
          const req = request(
            {
              host: '127.0.0.1',
              port,
              path: '/hook',
              method: 'POST',
              headers: { authorization: `Bearer ${TOKEN}`, host: `127.0.0.1:${port}`, ...extra },
            },
            (res) => {
              res.resume();
              res.on('end', () => resolve(res.statusCode ?? 0));
            },
          );
          req.on('error', reject);
          req.end(JSON.stringify({ agentId: 'a', turnId: 't', hookInput: {} }));
        });
      expect(await raw({ origin: 'http://evil.example' })).toBe(403);
      expect(await raw({ host: 'evil.example' })).toBe(403);
      expect(await raw({})).toBe(200); // an unknown turn is answered (with deny), not refused
    } finally {
      await approvals.close();
    }
  });
});

describe('the endpoint file', () => {
  let dir: string;
  beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'crew-endpoint-test-'))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('holds {port, token, pid, version} and is removed again', () => {
    const path = endpointPath(join(dir, 'userData'));
    expect(path.endsWith('endpoint.json')).toBe(true);
    writeEndpointFile(path, { port: 4321, token: 'tok', pid: 77, version: '1.2.3' });
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({
      port: 4321,
      token: 'tok',
      pid: 77,
      version: '1.2.3',
    });
    if (process.platform !== 'win32') expect(statSync(path).mode & 0o777).toBe(0o600);
    writeEndpointFile(path, { port: 4322, token: 'tok2', pid: 77, version: '1.2.3' }); // overwrite
    expect(JSON.parse(readFileSync(path, 'utf8')).port).toBe(4322);
    removeEndpointFile(path);
    expect(() => readFileSync(path)).toThrow();
    removeEndpointFile(path); // quiet when already gone
  });
});
