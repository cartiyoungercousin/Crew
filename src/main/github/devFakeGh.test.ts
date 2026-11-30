import { describe, expect, it } from 'vitest';
import { FakeRunner, okResult } from './ghTestKit';
import { createDevFakeGh, createDevFakeGhFromEnv } from './devFakeGh';
import { parseIssueList } from './issueCards';

describe('the dev-only fake gh', () => {
  const real = new FakeRunner().onCommand('git', [], okResult('real git\n'));

  it('is inert in a packaged app and without the variable', () => {
    expect(createDevFakeGhFromEnv({ CREW_DEV_FAKE_GH: '1' }, true, real)).toBeNull();
    expect(createDevFakeGhFromEnv({}, false, real)).toBeNull();
    expect(createDevFakeGhFromEnv({ CREW_DEV_FAKE_GH: '0' }, false, real)).toBeNull();
    expect(createDevFakeGhFromEnv({ CREW_DEV_FAKE_GH: '1' }, false, real)).not.toBeNull();
  });

  it('answers gh and the two git commands the GitHub features use, and hands the rest to real git', async () => {
    const fake = createDevFakeGh(real);
    const run = (program: 'gh' | 'git', ...args: string[]) =>
      fake.runner.run(program, args, { cwd: '/x' });
    expect((await run('gh', '--version')).stdout).toMatch(/^gh version/);
    expect((await run('gh', 'auth', 'status')).code).toBe(0);
    expect((await run('git', 'remote', 'get-url', 'origin')).stdout).toContain('github.com');
    expect((await run('git', 'push', '-u', 'origin', 'crew/x')).code).toBe(0);
    expect((await run('gh', 'pr', 'create')).stdout).toMatch(/\/pull\/\d+/);
    expect((await run('git', 'status')).stdout).toBe('real git\n');
    expect(real.callsOf('git', 'status')).toHaveLength(1);
    expect(real.callsOf('git', 'push')).toEqual([]); // the push never reached real git
  });

  it('shows updates and a closed issue from the second list on', async () => {
    const fake = createDevFakeGh(real);
    const list = async () =>
      parseIssueList((await fake.runner.run('gh', ['issue', 'list'], { cwd: '/x' })).stdout)!;
    const first = await list();
    const second = await list();
    expect(first.map((i) => i.number)).toEqual([12, 19, 23, 31]);
    expect(second.map((i) => i.number)).toEqual([12, 19, 31, 37]);
  });
});
