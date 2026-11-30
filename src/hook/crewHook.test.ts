import { describe, expect, it } from 'vitest';
import { HOOK_ENV, HOOK_ROUTE } from '../shared/hook';
import { ENV, HOOK_ROUTE as ROUTE, cliDecision, runHook, type HookDeps } from './crewHook';

const ENV_OK = {
  CREW_HOOK_URL: 'http://127.0.0.1:5555/hook',
  CREW_HOOK_TOKEN: 'tok',
  CREW_AGENT_ID: 'a1',
  CREW_TURN_ID: 't1',
};
const INPUT = { tool_name: 'Write', tool_input: { file_path: 'a.txt' }, tool_use_id: 'tu1' };

interface Calls {
  posts: { url: string; headers: Record<string, string>; body: string }[];
  out: string[];
}

function run(overrides: Partial<HookDeps> = {}, stdin = JSON.stringify(INPUT)) {
  const calls: Calls = { posts: [], out: [] };
  const deps: HookDeps = {
    env: ENV_OK,
    readStdin: async () => stdin,
    post: async (url, headers, body) => {
      calls.posts.push({ url, headers, body });
      return { status: 200, body: JSON.stringify({ decision: 'allow', reason: 'ok' }) };
    },
    write: (text) => calls.out.push(text),
    ...overrides,
  };
  return runHook(deps).then(() => calls);
}

const decisionOf = (calls: Calls) => {
  expect(calls.out).toHaveLength(1); // exactly one JSON document
  const parsed = JSON.parse(calls.out[0]!) as {
    hookSpecificOutput: {
      hookEventName: string;
      permissionDecision: string;
      permissionDecisionReason: string;
    };
  };
  expect(parsed.hookSpecificOutput.hookEventName).toBe('PreToolUse');
  return parsed.hookSpecificOutput;
};

describe('the hook script', () => {
  it('shares its constants with the shared contract', () => {
    expect(ROUTE).toBe(HOOK_ROUTE);
    expect(ENV).toEqual(HOOK_ENV);
  });

  it('formats the CLI decision exactly as documented', () => {
    expect(JSON.parse(cliDecision('allow', 'why'))).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
        permissionDecisionReason: 'why',
      },
    });
  });

  it('posts agent id, turn id and the hook input with the bearer token, and prints allow', async () => {
    const calls = await run();
    expect(calls.posts).toHaveLength(1);
    expect(calls.posts[0]!.url).toBe(ENV_OK.CREW_HOOK_URL);
    expect(calls.posts[0]!.headers.authorization).toBe('Bearer tok');
    expect(JSON.parse(calls.posts[0]!.body)).toEqual({
      agentId: 'a1',
      turnId: 't1',
      hookInput: INPUT,
    });
    expect(decisionOf(calls)).toMatchObject({
      permissionDecision: 'allow',
      permissionDecisionReason: 'ok',
    });
  });

  it('prints deny with the reason Crew gave', async () => {
    const calls = await run({
      post: async () => ({
        status: 200,
        body: JSON.stringify({ decision: 'deny', reason: 'The owner denied this in Crew.' }),
      }),
    });
    expect(decisionOf(calls)).toMatchObject({
      permissionDecision: 'deny',
      permissionDecisionReason: 'The owner denied this in Crew.',
    });
  });

  it('prints NOTHING when Crew has no opinion (not one of its running turns): no error in the chat, never an allow', async () => {
    const calls = await run({
      post: async () => ({
        status: 200,
        body: JSON.stringify({
          decision: 'none',
          reason: 'Crew is not running a turn for this agent.',
        }),
      }),
    });
    expect(calls.out).toEqual([]);
  });

  describe('prints nothing (and never a refusal or an allow) for anything that is not a recognised turn', () => {
    const quiet = async (deps: Partial<HookDeps>, stdin?: string) => {
      const calls = await run(deps, stdin);
      expect(calls.out).toEqual([]); // no output, so the CLI writes no refusal into the transcript
      return calls;
    };

    it('when the server is unreachable', async () => {
      await quiet({
        post: async () => {
          throw new Error('ECONNREFUSED');
        },
      });
    });

    it('when any connection variable is missing (a process Crew did not start for a turn)', async () => {
      for (const key of Object.keys(ENV_OK)) {
        const env = { ...ENV_OK, [key]: undefined };
        const calls = await quiet({ env });
        expect(calls.posts).toHaveLength(0);
      }
      await quiet({ env: {} });
    });

    it('when stdin is not JSON, not an object, or cannot be read', async () => {
      await quiet({}, 'not json');
      await quiet({}, '');
      await quiet({}, '[1,2]');
      await quiet({}, 'null');
      await quiet({
        readStdin: async () => {
          throw new Error('EPIPE');
        },
      });
    });

    it('when the server answers with an error status, even with an allow or deny body', async () => {
      for (const status of [401, 404, 500, 0]) {
        for (const decision of ['allow', 'deny']) {
          await quiet({
            post: async () => ({ status, body: JSON.stringify({ decision, reason: 'x' }) }),
          });
        }
      }
    });

    it('when the answer is garbage or not an exact allow / deny', async () => {
      for (const body of [
        '',
        'ok',
        '{}',
        'null',
        '{"decision":"maybe"}',
        '{"decision":"ALLOW"}',
        '{"decision":true}',
        '{"allow":true}',
        '["allow"]',
      ]) {
        await quiet({ post: async () => ({ status: 200, body }) });
      }
    });

    it('when something unexpected throws', async () => {
      const exploding = new Proxy(
        {},
        {
          get() {
            throw new Error('boom');
          },
        },
      );
      await quiet({ env: exploding as never });
    });

    it('and a mismatched or unknown agent / turn gets the server’s `none`, so no output at all', async () => {
      const bodies: string[] = [];
      await quiet({
        env: { ...ENV_OK, CREW_AGENT_ID: 'unknown-agent', CREW_TURN_ID: 'unknown-turn' },
        post: async (_url, _headers, body) => {
          bodies.push(body);
          return {
            status: 200,
            body: JSON.stringify({
              decision: 'none',
              reason: 'Crew is not running a turn for this agent.',
            }),
          };
        },
      });
      expect(JSON.parse(bodies[0]!)).toMatchObject({
        agentId: 'unknown-agent',
        turnId: 'unknown-turn',
      });
    });
  });

  it('gives a default reason when Crew sends none', async () => {
    const calls = await run({
      post: async () => ({ status: 200, body: JSON.stringify({ decision: 'allow' }) }),
    });
    expect(decisionOf(calls).permissionDecision).toBe('allow');
    expect(decisionOf(calls).permissionDecisionReason).toBe('Approved in Crew.');
  });
});
