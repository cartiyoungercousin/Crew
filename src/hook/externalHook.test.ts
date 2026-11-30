import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ENDPOINT_FILE_ENV,
  EXTERNAL_ROUTE as SHARED_ROUTE,
  HOOKS_PROMISE,
} from '../shared/external';
import {
  ENDPOINT_FILE_ENV as ENV_NAME,
  EXTERNAL_ROUTE,
  PERMISSION_HARD_CAP_MS,
  STATUS_TIMEOUT_MS,
  format,
  runExternalHook,
  type ExternalHookDeps,
  type HttpReply,
} from './externalHook';

const ENDPOINT = JSON.stringify({ port: 5151, token: 'tok', pid: 4242, version: '1.0.0' });
const PATH = 'C:/data/endpoint.json';

interface Calls {
  posts: { url: string; headers: Record<string, string>; body: string; timeout: number }[];
  out: string[];
  pidChecks: number[];
}

function run(
  stdin: unknown,
  overrides: Partial<ExternalHookDeps> = {},
  reply: HttpReply | Error = { status: 200, body: JSON.stringify({ action: 'none' }) },
) {
  const calls: Calls = { posts: [], out: [], pidChecks: [] };
  const deps: ExternalHookDeps = {
    env: { [ENV_NAME]: PATH },
    readStdin: async () => (typeof stdin === 'string' ? stdin : JSON.stringify(stdin)),
    readFile: (path) => {
      if (path !== PATH) throw new Error('ENOENT');
      return ENDPOINT;
    },
    pidAlive: (pid) => {
      calls.pidChecks.push(pid);
      return true;
    },
    post: async (url, headers, body, timeout) => {
      calls.posts.push({ url, headers, body, timeout });
      if (reply instanceof Error) throw reply;
      return reply;
    },
    write: (text) => calls.out.push(text),
    ...overrides,
  };
  return runExternalHook(deps).then(() => calls);
}

const PERMISSION = {
  hook_event_name: 'PermissionRequest',
  session_id: 's1',
  tool_name: 'Write',
  tool_input: { file_path: 'a.txt' },
};
const PRE = { hook_event_name: 'PreToolUse', session_id: 's1', tool_name: 'Read' };

const answer = (action: string, reason?: string, owner = true): HttpReply => ({
  status: 200,
  body: JSON.stringify({
    action,
    ...(reason ? { reason } : {}),
    ...(owner ? { owner: true } : {}),
  }),
});

describe('the external hook script: contract', () => {
  it('shares its constants with the shared contract', () => {
    expect(EXTERNAL_ROUTE).toBe(SHARED_ROUTE);
    expect(ENV_NAME).toBe(ENDPOINT_FILE_ENV);
  });

  it('posts the event and the CLI payload with the token to 127.0.0.1', async () => {
    const calls = await run(PRE);
    expect(calls.posts).toHaveLength(1);
    const post = calls.posts[0]!;
    expect(post.url).toBe('http://127.0.0.1:5151/external');
    expect(post.headers.authorization).toBe('Bearer tok');
    expect(JSON.parse(post.body)).toEqual({ event: 'PreToolUse', payload: PRE });
    expect(post.timeout).toBe(STATUS_TIMEOUT_MS);
    expect(STATUS_TIMEOUT_MS).toBeLessThanOrEqual(400);
    expect(calls.out).toEqual([]); // action none: prints nothing
  });

  it('waits long only for a permission request', async () => {
    const calls = await run(PERMISSION);
    expect(calls.posts[0]!.timeout).toBe(PERMISSION_HARD_CAP_MS);
    for (const event of [
      'Stop',
      'SessionStart',
      'UserPromptSubmit',
      'PostToolUse',
      'Notification',
    ]) {
      const c = await run({ hook_event_name: event, session_id: 's' });
      expect(c.posts[0]!.timeout).toBe(STATUS_TIMEOUT_MS);
    }
  });
});

describe('the external hook script: what it prints', () => {
  it('prints the documented PermissionRequest allow', async () => {
    const calls = await run(PERMISSION, {}, answer('allow'));
    expect(calls.out).toHaveLength(1);
    expect(JSON.parse(calls.out[0]!)).toEqual({
      hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } },
    });
  });

  it('prints the documented PermissionRequest deny with a message', async () => {
    const calls = await run(PERMISSION, {}, answer('deny', 'The owner denied this in Crew.'));
    expect(JSON.parse(calls.out[0]!)).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PermissionRequest',
        decision: { behavior: 'deny', message: 'The owner denied this in Crew.' },
      },
    });
  });

  it('prints nothing when Crew answers none (timeout / unknown session / quitting)', async () => {
    expect((await run(PERMISSION, {}, answer('none'))).out).toEqual([]);
  });

  it('never prints an allow for anything but a PermissionRequest', async () => {
    expect((await run(PRE, {}, answer('allow'))).out).toEqual([]);
    expect(format('Stop', { action: 'allow', owner: true })).toBeNull();
    expect(format('Notification', { action: 'deny', owner: true })).toBeNull();
  });

  it('prints an allow / deny only when it carries the owner click', async () => {
    expect((await run(PERMISSION, {}, answer('allow', undefined, false))).out).toEqual([]);
    expect((await run(PERMISSION, {}, answer('deny', 'x', false))).out).toEqual([]);
    expect(format('PermissionRequest', { action: 'allow' })).toBeNull();
    expect(format('PermissionRequest', { action: 'deny', reason: 'no' })).toBeNull();
  });

  it('never prints a decision, a deny or an ask for a PreToolUse, whatever Crew answers', async () => {
    for (const action of ['deny', 'ask', 'allow', 'none']) {
      for (const owner of [true, false]) {
        const calls = await run(PRE, {}, answer(action, 'Crew guard rule.', owner));
        expect(calls.out, `${action} ${owner}`).toEqual([]);
      }
    }
  });
});

describe('the external hook script fails open', () => {
  const silent = (calls: Calls) => expect(calls.out).toEqual([]);

  it('no endpoint variable: prints nothing, never connects', async () => {
    const calls = await run(PERMISSION, { env: {} });
    silent(calls);
    expect(calls.posts).toEqual([]);
  });

  it('missing endpoint file', async () => {
    const calls = await run(PERMISSION, {
      readFile: () => {
        throw new Error('ENOENT');
      },
    });
    silent(calls);
    expect(calls.posts).toEqual([]);
  });

  it('endpoint file is junk or has bad fields', async () => {
    for (const text of [
      '',
      'not json',
      '[]',
      '{}',
      JSON.stringify({ port: 0, token: 't', pid: 1 }),
      JSON.stringify({ port: 70000, token: 't', pid: 1 }),
      JSON.stringify({ port: 80.5, token: 't', pid: 1 }),
      JSON.stringify({ port: 80, token: '', pid: 1 }),
      JSON.stringify({ port: 80, token: 't', pid: 'x' }),
      JSON.stringify({ port: 80, token: 't' }),
    ]) {
      const calls = await run(PERMISSION, { readFile: () => text });
      silent(calls);
      expect(calls.posts, text).toEqual([]);
    }
  });

  it('stale endpoint file (the pid is dead): no connection attempt at all', async () => {
    const calls = await run(PERMISSION, { pidAlive: () => false });
    silent(calls);
    expect(calls.posts).toEqual([]);
  });

  it('connection refused / timeout / any network error', async () => {
    for (const message of ['ECONNREFUSED', 'timeout', 'socket hang up']) {
      silent(await run(PERMISSION, {}, new Error(message)));
      silent(await run(PRE, {}, new Error(message)));
    }
  });

  it('a non-200 status (wrong token, bad request, server error)', async () => {
    for (const status of [400, 401, 403, 404, 500]) {
      silent(
        await run(
          PERMISSION,
          {},
          { status, body: JSON.stringify({ action: 'allow', owner: true }) },
        ),
      );
    }
  });

  it('a body that is junk, an unknown action or has the wrong shape', async () => {
    for (const body of ['', 'garbage', '[]', '{}', '{"action":"yes"}', '{"action":1}', 'null']) {
      silent(await run(PERMISSION, {}, { status: 200, body }));
    }
  });

  it('unreadable stdin, stdin that is not an object, or no event name', async () => {
    silent(await run('not json'));
    silent(await run('[]'));
    silent(await run('null'));
    silent(await run({ session_id: 's' }));
    silent(await run({ hook_event_name: '' }));
    silent(
      await run(PERMISSION, {
        readStdin: async () => {
          throw new Error('stdin closed');
        },
      }),
    );
  });

  it('never throws, even if printing itself fails', async () => {
    await expect(
      run(PERMISSION, {}, answer('allow')).then(() => undefined),
    ).resolves.toBeUndefined();
    await expect(
      runExternalHook({
        env: { [ENV_NAME]: PATH },
        readStdin: async () => JSON.stringify(PERMISSION),
        readFile: () => ENDPOINT,
        pidAlive: () => true,
        post: async () => answer('allow'),
        write: () => {
          throw new Error('stdout closed');
        },
      }),
    ).resolves.toBeUndefined();
  });
});

describe('static guard: the external hook can never decide for a session it does not own', () => {
  const read = (path: string): string | null => {
    try {
      return readFileSync(path, 'utf8');
    } catch {
      return null;
    }
  };
  const targets: [string, string | null][] = [
    ['src/hook/externalHook.ts', read('src/hook/externalHook.ts')],
    ['src/hook/externalMain.ts', read('src/hook/externalMain.ts')],
    ['out/main/hook/externalHook.js (when built)', read('out/main/hook/externalHook.js')],
  ];

  for (const [name, code] of targets) {
    it(`${name} has no PreToolUse decision, no ask and only the PermissionRequest shape`, () => {
      if (code === null) return; // the build output only exists after electron-vite build
      expect(code).not.toMatch(/permissionDecision/);
      expect(code).not.toMatch(/hookEventName:\s*['"]PreToolUse['"]/);
      expect(code).not.toMatch(/Crew asks you first/);
      expect(code).not.toMatch(/permission_mode/); // it never reads the mode: the manager decides to stay out
      // the only printed event name is PermissionRequest
      const names = [...code.matchAll(/hookEventName:\s*['"](\w+)['"]/g)].map((m) => m[1]);
      expect([...new Set(names)].filter((n) => n !== 'PermissionRequest')).toEqual([]);
      // an allow / deny is gated on the user's click
      if (name.endsWith('externalHook.ts')) expect(code).toMatch(/answer\.owner !== true/);
    });
  }

  it('prints nothing for any event with any reply but the owner click, in any permission mode', async () => {
    const events = [
      'SessionStart',
      'UserPromptSubmit',
      'PreToolUse',
      'PostToolUse',
      'PostToolUseFailure',
      'PermissionRequest',
      'Notification',
      'Stop',
      'SubagentStop',
      'SessionEnd',
    ];
    for (const mode of ['default', 'bypassPermissions', 'acceptEdits', 'plan']) {
      for (const event of events) {
        for (const action of ['none', 'allow', 'deny', 'ask']) {
          const calls = await run(
            { hook_event_name: event, session_id: 's', permission_mode: mode, tool_name: 'Bash' },
            {},
            answer(action, 'rule', false),
          );
          expect(calls.out, `${event} ${mode} ${action}`).toEqual([]);
        }
      }
    }
  });

  it('the install preview says plainly that Crew never changes what sessions may do', () => {
    expect(HOOKS_PROMISE).toBe(
      'Crew never changes what your sessions are allowed to do; it only lets you answer prompts Claude would show anyway.',
    );
  });
});
