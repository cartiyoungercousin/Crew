import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { HookAnswer, HookDecision } from '@shared/hook';
import { ApprovalServer, type HookCall } from './ApprovalServer';

let server: ApprovalServer;
const TOKEN = 'secret-token';

beforeEach(async () => {
  server = new ApprovalServer({ token: TOKEN });
  await server.start();
});
afterEach(() => server.close());

interface PostOptions {
  token?: string | null;
  agentId?: string;
  turnId?: string;
  hookInput?: Record<string, unknown>;
  body?: string;
  method?: string;
  path?: string;
}

async function post(options: PostOptions = {}) {
  const url = options.path ? server.url.replace('/hook', options.path) : server.url;
  const res = await fetch(url, {
    method: options.method ?? 'POST',
    headers: {
      'content-type': 'application/json',
      ...(options.token === null ? {} : { authorization: `Bearer ${options.token ?? TOKEN}` }),
    },
    ...(options.method === 'GET'
      ? {}
      : {
          body:
            options.body ??
            JSON.stringify({
              agentId: options.agentId ?? 'a1',
              turnId: options.turnId ?? 't1',
              hookInput: options.hookInput ?? {
                tool_name: 'Write',
                tool_use_id: 'u1',
                tool_input: {},
              },
            }),
        }),
  });
  return { status: res.status, json: (await res.json()) as HookAnswer };
}

const allow = async (): Promise<HookDecision> => ({ decision: 'allow', reason: 'ok' });

describe('ApprovalServer', () => {
  it('listens on 127.0.0.1 only, on a real port', async () => {
    expect(server.isListening).toBe(true);
    const { port } = new URL(server.url);
    expect(Number(port)).toBeGreaterThan(0);
    expect(new URL(server.url).hostname).toBe('127.0.0.1');
    // The socket is bound to the loopback address, not "::" / 0.0.0.0.
    const address = (
      server as unknown as { server: { address(): { address: string } } }
    ).server.address();
    expect(address.address).toBe('127.0.0.1');
  });

  it('start() is idempotent and the token is random per instance', async () => {
    const a = new ApprovalServer();
    const b = new ApprovalServer();
    expect(a.token).toMatch(/^[0-9a-f]{64}$/);
    expect(a.token).not.toBe(b.token);
    const p1 = await a.start();
    expect(await a.start()).toBe(p1);
    await a.close();
  });

  it('passes the hook input to the registered handler and returns its decision', async () => {
    let seen: HookCall | null = null;
    server.registerTurn('a1', 't1', async (call) => {
      seen = call;
      return { decision: 'allow', reason: 'Approved by the owner.' };
    });
    const res = await post();
    expect(res).toEqual({
      status: 200,
      json: { decision: 'allow', reason: 'Approved by the owner.' },
    });
    expect(seen!.hookInput).toMatchObject({ tool_name: 'Write', tool_use_id: 'u1' });
  });

  it('holds the response open until a decision exists (no app-side timeout)', async () => {
    let release!: (d: HookDecision) => void;
    server.registerTurn('a1', 't1', () => new Promise<HookDecision>((r) => (release = r)));
    let done = false;
    const pending = post().then((r) => {
      done = true;
      return r;
    });
    await new Promise((r) => setTimeout(r, 300));
    expect(done).toBe(false);
    release({ decision: 'deny', reason: 'no' });
    expect(await pending).toEqual({ status: 200, json: { decision: 'deny', reason: 'no' } });
  });

  it('serves several held requests for different agents independently', async () => {
    const releases = new Map<string, (d: HookDecision) => void>();
    for (const id of ['a1', 'a2']) {
      server.registerTurn(id, 't-' + id, () => new Promise((r) => releases.set(id, r)));
    }
    const p1 = post({ agentId: 'a1', turnId: 't-a1' });
    const p2 = post({ agentId: 'a2', turnId: 't-a2' });
    await new Promise((r) => setTimeout(r, 100));
    releases.get('a2')!({ decision: 'allow', reason: 'two' });
    expect((await p2).json.reason).toBe('two');
    releases.get('a1')!({ decision: 'deny', reason: 'one' });
    expect((await p1).json.reason).toBe('one');
  });

  describe('denies', () => {
    beforeEach(() => {
      server.registerTurn('a1', 't1', allow);
    });

    it('a wrong, missing or malformed token (401), without calling the handler', async () => {
      let called = 0;
      server.registerTurn('a1', 't1', async () => {
        called++;
        return { decision: 'allow', reason: '' };
      });
      for (const token of ['wrong', '', TOKEN + 'x', TOKEN.slice(1), null]) {
        const res = await post({ token });
        expect(res.status).toBe(401);
        expect(res.json.decision).toBe('deny');
      }
      expect(called).toBe(0);
    });

    it('an unknown agent gets no opinion (nothing printed, nothing allowed)', async () => {
      const res = await post({ agentId: 'nobody' });
      expect(res).toMatchObject({ status: 200, json: { decision: 'none' } });
    });

    it("a turn that is not the agent's current turn gets no opinion (never a refusal)", async () => {
      const res = await post({ turnId: 'old-turn' });
      expect(res).toMatchObject({ status: 200, json: { decision: 'none' } });
    });

    it('everything after the turn is unregistered', async () => {
      const unregister = server.registerTurn('a2', 't9', allow);
      expect((await post({ agentId: 'a2', turnId: 't9' })).json.decision).toBe('allow');
      unregister();
      expect((await post({ agentId: 'a2', turnId: 't9' })).json.decision).toBe('none');
    });

    it('a newer turn replaces the older registration', async () => {
      server.registerTurn('a1', 't2', allow);
      expect((await post({ turnId: 't1' })).json.decision).toBe('none');
      expect((await post({ turnId: 't2' })).json.decision).toBe('allow');
    });

    it('an old registration cannot remove a newer one', async () => {
      const first = server.registerTurn('a3', 't1', allow);
      server.registerTurn('a3', 't2', allow);
      first();
      expect((await post({ agentId: 'a3', turnId: 't2' })).json.decision).toBe('allow');
    });

    it('junk bodies, wrong methods and wrong paths', async () => {
      expect((await post({ body: 'nope' })).status).toBe(400);
      expect((await post({ body: '[]' })).status).toBe(400);
      expect((await post({ body: JSON.stringify({ agentId: 'a1' }) })).status).toBe(400);
      expect(
        (await post({ body: JSON.stringify({ agentId: 'a1', turnId: 't1', hookInput: 5 }) }))
          .status,
      ).toBe(400);
      expect((await post({ method: 'GET' })).status).toBe(404);
      expect((await post({ path: '/other' })).status).toBe(404);
    });

    it('a handler that throws', async () => {
      server.registerTurn('a1', 't1', async () => {
        throw new Error('boom');
      });
      expect(await post()).toMatchObject({ status: 200, json: { decision: 'deny' } });
    });

    it('an allow that was decided after the turn ended', async () => {
      let release!: (d: HookDecision) => void;
      const unregister = server.registerTurn('a1', 't1', () => new Promise((r) => (release = r)));
      const pending = post();
      await new Promise((r) => setTimeout(r, 100));
      unregister();
      release({ decision: 'allow', reason: 'late' });
      expect((await pending).json.decision).toBe('deny');
    });
  });

  it('tells the handler when the hook goes away while waiting', async () => {
    let signal!: AbortSignal;
    server.registerTurn(
      'a1',
      't1',
      (call) =>
        new Promise<HookDecision>(() => {
          signal = call.signal; // never answers
        }),
    );
    const controller = new AbortController();
    const request = fetch(server.url, {
      method: 'POST',
      headers: { authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({ agentId: 'a1', turnId: 't1', hookInput: {} }),
      signal: controller.signal,
    }).catch(() => null);
    await new Promise((r) => setTimeout(r, 200));
    expect(signal.aborted).toBe(false);
    controller.abort(); // the hook process was killed
    await request;
    await new Promise((r) => setTimeout(r, 200));
    expect(signal.aborted).toBe(true);
  });

  it('close() stops listening and drops waiting hooks (they fail closed on the hook side)', async () => {
    server.registerTurn('a1', 't1', () => new Promise<HookDecision>(() => {}));
    const pending = post().then(
      () => 'answered',
      () => 'dropped',
    );
    await new Promise((r) => setTimeout(r, 100));
    await server.close();
    expect(server.isListening).toBe(false);
    expect(await pending).toBe('dropped');
  });
});

describe('the InstructionsLoaded route (observation only)', () => {
  const hookInput = { hook_event_name: 'InstructionsLoaded', file_path: 'C:/p/CLAUDE.md' };
  const send = (over: { token?: string | null; agentId?: string; turnId?: string } = {}) =>
    fetch(server.instructionsUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(over.token === null ? {} : { authorization: `Bearer ${over.token ?? TOKEN}` }),
      },
      body: JSON.stringify({
        agentId: over.agentId ?? 'a1',
        turnId: over.turnId ?? 't1',
        hookInput,
      }),
    });

  it('tells the observer of the running turn, and answers at once with no body', async () => {
    const heard: Record<string, unknown>[] = [];
    server.registerTurn('a1', 't1', allow, { instructionsLoaded: (i) => heard.push(i) });
    const res = await send();
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    expect(heard).toEqual([hookInput]);
  });

  it('ignores a wrong token, an unknown agent and a stale turn (and still answers)', async () => {
    const heard: unknown[] = [];
    server.registerTurn('a1', 't1', allow, { instructionsLoaded: (i) => heard.push(i) });
    expect((await send({ token: 'nope' })).status).toBe(401);
    expect((await send({ token: null })).status).toBe(401);
    expect((await send({ agentId: 'zzz' })).status).toBe(204);
    expect((await send({ turnId: 'old' })).status).toBe(204);
    expect(heard).toEqual([]);
  });

  it('a turn without an observer, or an observer that throws, changes nothing', async () => {
    server.registerTurn('a1', 't1', allow);
    expect((await send()).status).toBe(204);
    server.registerTurn('a1', 't1', allow, {
      instructionsLoaded: () => {
        throw new Error('boom');
      },
    });
    expect((await send()).status).toBe(204);
  });

  it('does not touch the tool route: a tool request is still never allowed without a registered turn', async () => {
    const result = await post({ agentId: 'nobody' });
    expect(result.json.decision).toBe('none');
    server.registerTurn('a1', 't1', allow, { instructionsLoaded: () => {} });
    expect((await post()).json).toEqual({ decision: 'allow', reason: 'ok' });
  });
});

describe('a hook call that names the wrong agent or turn (Continue in Crew)', () => {
  const owns = (id: string) => ({ ownsSession: (s: string) => s === id });
  const input = (session: string) => ({
    tool_name: 'Read',
    tool_use_id: 'u1',
    tool_input: {},
    session_id: session,
  });

  it('is matched to the running turn of the agent that owns the CLI session in the hook input', async () => {
    const seen: string[] = [];
    server.registerTurn(
      'agent-1',
      'turn-1',
      async (call) => {
        seen.push(String(call.hookInput.session_id));
        return { decision: 'allow', reason: 'Allowed by Crew.' };
      },
      owns('original-session'),
    );
    const res = await post({
      agentId: 'some-other-agent',
      turnId: 'turn-77',
      hookInput: input('original-session'),
    });
    expect(res).toEqual({ status: 200, json: { decision: 'allow', reason: 'Allowed by Crew.' } });
    expect(seen).toEqual(['original-session']);
  });

  it('is still gated by that turn: a session nobody owns gets no opinion, never an allow', async () => {
    server.registerTurn('agent-1', 'turn-1', allow, owns('original-session'));
    const res = await post({ agentId: 'ghost', hookInput: input('another-session') });
    expect(res.json.decision).toBe('none');
  });

  it('never rescues an older turn of the same agent: a leftover process gets no opinion', async () => {
    server.registerTurn('agent-1', 'turn-2', allow, owns('s1'));
    const res = await post({ agentId: 'agent-1', turnId: 'turn-1', hookInput: input('s1') });
    expect(res.json.decision).toBe('none');
  });

  it('the exact agent and turn win over a session match', async () => {
    const who: string[] = [];
    const said = (name: string) => async (): Promise<HookDecision> => {
      who.push(name);
      return { decision: 'allow', reason: '' };
    };
    server.registerTurn('a', 't', said('a'), owns('x'));
    server.registerTurn('b', 't', said('b'), owns('y'));
    await post({ agentId: 'a', turnId: 't', hookInput: input('y') });
    expect(who).toEqual(['a']);
  });
});
