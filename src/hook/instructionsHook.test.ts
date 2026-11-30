import { describe, expect, it } from 'vitest';
import { INSTRUCTIONS_ENV_URL, INSTRUCTIONS_ROUTE, HOOK_ENV } from '../shared/hook';
import {
  INSTRUCTIONS_ENV,
  runInstructionsHook,
  type InstructionsHookDeps,
} from './instructionsHook';

const env = {
  CREW_INSTRUCTIONS_URL: 'http://127.0.0.1:1/instructions',
  CREW_HOOK_TOKEN: 'tok',
  CREW_AGENT_ID: 'a1',
  CREW_TURN_ID: 't1',
};
const input = { hook_event_name: 'InstructionsLoaded', file_path: 'C:/p/CLAUDE.md' };

function deps(over: Partial<InstructionsHookDeps> = {}) {
  const posts: { url: string; headers: Record<string, string>; body: string }[] = [];
  const full: InstructionsHookDeps = {
    env,
    readStdin: async () => JSON.stringify(input),
    post: async (url, headers, body) => void posts.push({ url, headers, body }),
    ...over,
  };
  return { full, posts };
}

describe('the InstructionsLoaded hook script', () => {
  it('shares its constants with the shared contract', () => {
    expect(INSTRUCTIONS_ENV).toEqual({
      url: INSTRUCTIONS_ENV_URL,
      token: HOOK_ENV.token,
      agentId: HOOK_ENV.agentId,
      turnId: HOOK_ENV.turnId,
    });
    expect(INSTRUCTIONS_ROUTE).toBe('/instructions');
  });

  it('forwards the CLI input with the run details and the bearer token', async () => {
    const { full, posts } = deps();
    await runInstructionsHook(full);
    expect(posts).toHaveLength(1);
    expect(posts[0]!.url).toBe(env.CREW_INSTRUCTIONS_URL);
    expect(posts[0]!.headers.authorization).toBe('Bearer tok');
    expect(JSON.parse(posts[0]!.body)).toEqual({ agentId: 'a1', turnId: 't1', hookInput: input });
  });

  it('does nothing, and never throws, when anything is missing or wrong', async () => {
    const broken: Partial<InstructionsHookDeps>[] = [
      { env: {} },
      { env: { ...env, CREW_HOOK_TOKEN: undefined } },
      { readStdin: async () => 'not json' },
      { readStdin: async () => '[1]' },
      { readStdin: async () => 'null' },
      {
        readStdin: async () => {
          throw new Error('EPIPE');
        },
      },
      {
        post: async () => {
          throw new Error('down');
        },
      },
    ];
    for (const over of broken) {
      const { full } = deps(over);
      await expect(runInstructionsHook(full)).resolves.toBeUndefined();
    }
  });

  it('never prints a decision: the deps have no way to write to stdout', () => {
    const { full } = deps();
    expect(Object.keys(full).sort()).toEqual(['env', 'post', 'readStdin']);
  });
});
