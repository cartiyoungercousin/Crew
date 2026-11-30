import { describe, expect, it } from 'vitest';
import {
  NOTICE_BURST_MS,
  NOTICE_REPEAT_MS,
  NoticeGate,
  approvalWhat,
  noticePlace,
  noticeTitle,
} from './noticeGate';

function gate(looking: (id: string) => boolean = () => false) {
  let t = 5_000_000;
  const g = new NoticeGate({ now: () => t, ownerLooking: looking });
  return { g, advance: (ms: number) => (t += ms) };
}

describe('NoticeGate: never twice', () => {
  it('the same agent, state and request alerts once, however much later it comes back', () => {
    const { g, advance } = gate();
    expect(g.admit({ agentId: 'scout', state: 'approval', ref: 'r1' })).toBe(true);
    expect(g.admit({ agentId: 'scout', state: 'approval', ref: 'r1' })).toBe(false);
    advance(60 * 60_000);
    expect(g.admit({ agentId: 'scout', state: 'approval', ref: 'r1' })).toBe(false);
  });

  it('the same finished turn alerts once; the next turn alerts again', () => {
    const { g, advance } = gate();
    expect(g.admit({ agentId: 'scout', state: 'done', ref: 'turn-1' })).toBe(true);
    expect(g.admit({ agentId: 'scout', state: 'done', ref: 'turn-1' })).toBe(false);
    advance(NOTICE_BURST_MS + 1);
    expect(g.admit({ agentId: 'scout', state: 'done', ref: 'turn-2' })).toBe(true);
  });

  it('waiting, working, waiting within a few seconds is one alert, and its return later is not news', () => {
    const { g, advance } = gate();
    expect(g.admit({ agentId: 'scout', state: 'approval', ref: 'r1' })).toBe(true);
    advance(3000);
    expect(g.admit({ agentId: 'scout', state: 'approval', ref: 'r2' })).toBe(false); // same burst
    advance(NOTICE_BURST_MS * 3);
    expect(g.admit({ agentId: 'scout', state: 'approval', ref: 'r2' })).toBe(false);
    expect(g.admit({ agentId: 'scout', state: 'approval', ref: 'r3' })).toBe(true);
  });

  it('without a ref, the same agent and state waits ten minutes before it alerts again', () => {
    const { g, advance } = gate();
    expect(g.admit({ agentId: 'scout', state: 'call:usageLimit' })).toBe(true);
    advance(NOTICE_REPEAT_MS - 1);
    expect(g.admit({ agentId: 'scout', state: 'call:usageLimit' })).toBe(false);
    advance(2);
    expect(g.admit({ agentId: 'scout', state: 'call:usageLimit' })).toBe(true);
  });

  it('keeps agents and states apart', () => {
    const { g } = gate();
    expect(g.admit({ agentId: 'scout', state: 'approval', ref: 'r1' })).toBe(true);
    expect(g.admit({ agentId: 'maya', state: 'approval', ref: 'r1' })).toBe(true);
    expect(g.admit({ agentId: 'scout', state: 'done', ref: 't1' })).toBe(true);
  });
});

describe('NoticeGate: stay quiet where the owner already is', () => {
  it('says no while the owner is looking, and records nothing, so a later alert still goes out', () => {
    let looking = true;
    const { g } = gate(() => looking);
    expect(g.admit({ agentId: 'scout', state: 'done', ref: 't1' })).toBe(false);
    looking = false;
    expect(g.admit({ agentId: 'scout', state: 'done', ref: 't2' })).toBe(true);
  });

  it('is asked about the agent the alert is for', () => {
    const asked: string[] = [];
    const { g } = gate((id) => {
      asked.push(id);
      return id === 'scout';
    });
    expect(g.admit({ agentId: 'scout', state: 'done', ref: 't1' })).toBe(false);
    expect(g.admit({ agentId: 'maya', state: 'done', ref: 't1' })).toBe(true);
    expect(asked).toEqual(['scout', 'maya']);
  });
});

describe('always say which', () => {
  it('titles name the agent and where it works, never just "Crew"', () => {
    expect(noticeTitle('Scout', 'web-app')).toBe('Scout in web-app');
    expect(noticeTitle('Scout', null)).toBe('Scout');
    expect(noticeTitle('  ', null)).toBe('An agent');
    expect(noticeTitle('', null)).not.toBe('Crew');
  });

  it("the place is the room's name, else the folder's last part", () => {
    const rooms = (id: string) => (id === 'r1' ? 'Web app' : null);
    expect(noticePlace({ roomId: 'r1', workspacePath: '/work/web' }, rooms)).toBe('Web app');
    expect(noticePlace({ roomId: 'gone', workspacePath: '/work/web/' }, rooms)).toBe('web');
    expect(
      noticePlace({ workspacePath: '', external: { cwd: 'C:\\Users\\me\\shop' } }, rooms),
    ).toBe('shop');
    expect(noticePlace({ workspacePath: '' }, rooms)).toBeNull();
  });

  it('an approval names the tool and a file, never a command or a URL', () => {
    expect(approvalWhat({ tool: 'Edit', kind: 'edit', target: '/w/src/app.ts' })).toBe(
      'Edit app.ts',
    );
    expect(approvalWhat({ tool: 'Read', kind: 'read', target: 'C:\\w\\.env' })).toBe('Read .env');
    expect(approvalWhat({ tool: 'Bash', kind: 'command', target: 'curl -H "token: x"' })).toBe(
      'Bash',
    );
    expect(approvalWhat({ tool: 'WebFetch', kind: 'web', target: 'https://x.y/?k=1' })).toBe(
      'WebFetch',
    );
  });
});
