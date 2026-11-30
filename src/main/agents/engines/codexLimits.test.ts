// Codex's plan limits for Crew's own Codex agents

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AgentConfig } from '@shared/agent';
import { createAgentState, reduceAgent } from '@shared/agentReducer';
import type { AgentEvent, RawAgentEvent } from '@shared/events';
import { offersLimitContinue } from '@shared/queue/model';
import { createFakeSpawn } from '../cli/fakeCli';
import { EngineCliAdapter, LIMIT_READ_MS } from './EngineCliAdapter';
import {
  codexResetTime,
  looksLikeCodexLimit,
  readRateLimits,
  type LimitReport,
} from './codexLimits';
import { lastLimits, readOwnLimits, sessionDayFolders } from './codexOwnLimits';

const NOW = new Date(2026, 11, 21, 13, 5).getTime();
const flush = () => new Promise((r) => setImmediate(r));

describe('the sentence Codex ends a limited turn with', () => {
  it('reads the reset time, today and on another day', () => {
    expect(
      codexResetTime(
        'You’ve hit your usage limit. Upgrade to Pro (https://x), visit https://y to purchase more credits or try again at 3:40 PM.',
        NOW,
      ),
    ).toBe(new Date(2026, 11, 21, 15, 40).getTime());
    expect(
      codexResetTime('You’ve hit your usage limit. Try again at Jan 1st, 2027 12:05 AM.', NOW),
    ).toBe(new Date(2027, 0, 1, 0, 5).getTime());
    expect(codexResetTime('… or try again at 12:30 PM.', NOW)).toBe(
      new Date(2026, 11, 21, 12, 30).getTime(),
    );
    for (const none of [
      'You’ve hit your usage limit. Try again later.',
      'try again at 25:99 PM',
      'try again at Foo 3rd, 2026 1:00 AM',
    ])
      expect(codexResetTime(none, NOW)).toBeUndefined();
  });

  it('knows a plan limit from a passing problem', () => {
    for (const yes of [
      "You've hit your usage limit.",
      'You’ve hit your usage limit for GPT-6. Switch to another model now, or try again later.',
      'Your workspace is out of credits. Add credits to continue.',
      'You hit your spend cap set in your workspace.',
    ])
      expect(looksLikeCodexLimit(yes)).toBe(true);
    for (const no of [
      'stream disconnected before completion',
      'exceeded retry limit, last status: 429 Too Many Requests',
      'Selected model is at capacity.',
      'context window limit',
    ])
      expect(looksLikeCodexLimit(no)).toBe(false);
  });

  it('when both windows are full, work can go on at the later reset', () => {
    const w = (p: number, m: number, r: number) => ({
      used_percent: p,
      window_minutes: m,
      resets_at: r,
    });
    expect(
      readRateLimits({
        primary: w(100, 300, 2_000_000_000),
        secondary: w(100, 10080, 2_000_400_000),
        rate_limit_reached_type: 'rate_limit_reached',
      })?.rejected,
    ).toEqual({ status: 'rejected', resetsAt: 2_000_400_000_000, limitType: 'seven_day' });
    expect(readRateLimits({ primary: w(20, 300, 1), secondary: null })?.warning).toBeNull();
    expect(readRateLimits(null)).toBeNull();
    expect(readRateLimits({ credits: null })).toBeNull();
  });
});

const config: AgentConfig = {
  id: 'a1',
  name: 'Coder',
  role: '',
  color: '#fff',
  voice: null,
  voiceMuted: false,
  workspacePath: '/w',
  model: null,
  adapter: 'codex-cli',
  permissionProfile: 'read_only',
};

function rig(readLimits?: () => Promise<LimitReport | null>) {
  const fake = createFakeSpawn();
  const events: RawAgentEvent[] = [];
  const now = { t: NOW };
  let session: string | null = 's-1';
  const adapter = new EngineCliAdapter(config, (e) => events.push(e), 'codex-cli', {
    getLaunch: () => ({ command: 'node', prefixArgs: [], path: 'codex' }),
    getSessionId: () => session,
    onSessionId: (id) => (session = id),
    clearSessionId: () => (session = null),
    spawn: fake.spawn,
    killTree: () => {},
    ensureDir: () => {},
    now: () => now.t,
    ...(readLimits ? { readLimits } : {}),
  });
  adapter.send({ turnId: 't1', text: 'go' });
  const say = async (...lines: unknown[]) => {
    for (const l of lines) fake.calls[0]!.child.say(JSON.stringify(l) + '\n');
    await flush();
  };
  return {
    fake,
    events,
    now,
    say,
    exit: async (c = 1) => (fake.calls[0]!.child.exit(c), await flush(), await flush()),
  };
}

describe("a Codex agent's turn", () => {
  const text = 'You’ve hit your usage limit. Try again at 3:40 PM.';
  const resetsAt = new Date(2026, 11, 21, 15, 40).getTime();

  it('that hits the limit is shown as one, with "Continue when the limit resets", not as a raw error', async () => {
    const r = rig();
    await r.say(
      { type: 'turn.started' },
      { type: 'error', message: text },
      { type: 'turn.failed', error: { message: text } },
    );
    await r.exit();
    expect(r.events.map((e) => e.type)).toEqual([
      'thinking',
      'usage_limit',
      'message_delta',
      'message_done',
      'turn_end',
    ]);
    let state = createAgentState(config);
    state = { ...state, busy: true, currentTurnId: 't1' };
    r.events.forEach(
      (e, i) => (state = reduceAgent(state, { ...e, seq: i + 1, ts: NOW } as AgentEvent)),
    );
    expect(state).toMatchObject({
      visual: 'error',
      busy: false,
      limit: { status: 'rejected', resetsAt },
    });
    expect(offersLimitContinue(state.limit, NOW)).toBe(true);
    expect(state.messages.at(-1)?.text).toMatch(/^Usage limit reached\. It resets/);
  });

  it('is a limit too when Codex leaves right after saying so', async () => {
    const r = rig();
    await r.say({ type: 'turn.started' }, { type: 'error', message: text });
    await r.exit();
    expect(r.events.filter((e) => e.type === 'usage_limit')).toHaveLength(1);
    expect(r.events.filter((e) => e.type === 'turn_end')).toHaveLength(1);
  });

  it('warns while it runs, once, and never after the turn', async () => {
    let reads = 0;
    const near: LimitReport = { status: 'warning', resetsAt, limitType: 'five_hour' };
    const r = rig(async () => (reads++, near));
    await flush();
    await r.say({ type: 'turn.started' });
    expect(reads).toBe(1);
    r.now.t += LIMIT_READ_MS;
    await r.say({ type: 'item.started', item: { id: 'i', type: 'reasoning' } });
    expect(reads).toBe(2);
    expect(r.events.filter((e) => e.type === 'usage_limit').map((e) => e.payload)).toEqual([near]);
    await r.say({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } });
    expect(r.events.at(-1)?.type).toBe('turn_end');
  });

  it('a failed read, or a report from before the last reset, says nothing', async () => {
    for (const read of [
      async () => Promise.reject(new Error('x')),
      async (): Promise<LimitReport> => ({ status: 'warning', resetsAt: NOW - 1 }),
    ]) {
      const r = rig(read);
      await r.say({ type: 'turn.started' });
      expect(r.events.some((e) => e.type === 'usage_limit')).toBe(false);
    }
  });
});

describe("Crew's own session file", () => {
  let home = '';
  afterEach(() => home && rmSync(home, { recursive: true, force: true }));

  it('is found by the time in its id, and only its last limit report is read', async () => {
    home = mkdtempSync(join(tmpdir(), 'crew-codex-'));
    const made = new Date(2026, 11, 21, 9).getTime();
    const hex = made.toString(16).padStart(12, '0');
    const id = `${hex.slice(0, 8)}-${hex.slice(8)}-7abc-8def-0123456789ab`;
    expect(sessionDayFolders(id)[0]).toBe(join('2026', '12', '21'));
    expect(sessionDayFolders('not-a-uuid')).toEqual([]);
    const day = join(home, 'sessions', '2026', '12', '21');
    mkdirSync(day, { recursive: true });
    const count = (percent: number) =>
      JSON.stringify({
        type: 'event_msg',
        payload: {
          type: 'token_count',
          rate_limits: {
            primary: { used_percent: percent, window_minutes: 300, resets_at: 2_000_000_000 },
          },
        },
      });
    writeFileSync(
      join(day, `rollout-2026-12-21T09-00-00-${id}.jsonl`),
      [count(99), 'x'.repeat(300_000), count(50), count(94), '{"half'].join('\n'),
    );
    expect(await readOwnLimits(home, id)).toEqual({
      status: 'warning',
      resetsAt: 2_000_000_000_000,
      limitType: 'five_hour',
    });
    expect(lastLimits(count(99) + '\n' + count(3))).toBeNull(); // the newest one counts
    expect(await readOwnLimits(join(home, 'nowhere'), id)).toBeNull();
  });
});
