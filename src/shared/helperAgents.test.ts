import { describe, expect, it } from 'vitest';
import type { AgentState, SubagentInfo } from './agent';
import { createAgentState } from './agentReducer';
import {
  countSplitText,
  findHelper,
  helperAgentState,
  helperKey,
  helperName,
  helperViewByKey,
  helperViews,
  isHelperAgent,
  isHelperKey,
  isLongRunning,
  parseHelperKey,
  pickPromoted,
  promotionCandidates,
  PROMOTE_AFTER_MS,
} from './helperAgents';

const NOW = 10_000_000;

function sub(id: string, over: Partial<SubagentInfo> = {}): SubagentInfo {
  return { id, description: `Task ${id}`, visual: 'reading', label: 'Reading a.ts', ...over };
}

function lead(over: Partial<AgentState> = {}, id = 'ext-lead'): AgentState {
  const base = createAgentState({
    id,
    name: 'proof-lead',
    role: '',
    color: '#74b9e8',
    voice: null,
    voiceMuted: false,
    workspacePath: 'C:\\work\\app',
    model: null,
    adapter: 'external',
    permissionProfile: 'ask',
    external: { sessionId: 's1', cwd: 'C:\\work\\app' },
  });
  return { ...base, ...over };
}

describe('helper keys', () => {
  it('round-trip, and nothing else parses as one', () => {
    const key = helperKey('ext-lead', 'toolu_01ABC');
    expect(key).toBe('helper:ext-lead::toolu_01ABC');
    expect(isHelperKey(key)).toBe(true);
    expect(parseHelperKey(key)).toEqual({ leadId: 'ext-lead', helperId: 'toolu_01ABC' });
    for (const other of [
      'ext-lead',
      'ra_1234abcd_ab12',
      'ext-lead/toolu_1',
      'helper:',
      'helper:x::',
      null,
    ]) {
      expect(isHelperKey(other) && parseHelperKey(other) !== null).toBe(false);
    }
  });
});

describe('what a helper is', () => {
  it('is long-running when started in the background or after a minute', () => {
    expect(isLongRunning(sub('a', { startedAt: NOW - 5_000 }), NOW)).toBe(false);
    expect(isLongRunning(sub('a', { startedAt: NOW - PROMOTE_AFTER_MS }), NOW)).toBe(true);
    expect(isLongRunning(sub('a', { startedAt: NOW, who: { background: true } }), NOW)).toBe(true);
    // the session's own start time wins over when Crew first heard of it
    expect(
      isLongRunning(sub('a', { startedAt: NOW, who: { startedAt: NOW - 120_000 } }), NOW),
    ).toBe(true);
    expect(isLongRunning(sub('a'), NOW)).toBe(false);
  });

  it('goes by the name the lead gave it, else its task, else its type, cut short', () => {
    expect(helperName(sub('a', { who: { name: 'Rita', agentType: 'code-reviewer' } }))).toBe(
      'Rita',
    );
    expect(helperName(sub('a', { description: 'Map the office pipeline' }))).toBe(
      'Map the office pipeline',
    );
    expect(helperName(sub('a', { description: 'A very long task description that goes on' }))).toBe(
      'A very long task descript…',
    );
    expect(helperName(sub('a', { description: 'Subagent', who: { agentType: 'Explore' } }))).toBe(
      'Explore',
    );
  });

  it('lists its helpers with their own state; finished ones show done or failed and fade', () => {
    const l = lead({
      subagents: [sub('r1', { startedAt: NOW - 1000 })],
      finishedSubagents: [
        { ...sub('f1'), endedAt: NOW - 1000, ok: true },
        { ...sub('f2'), endedAt: NOW - 2000, ok: false },
        { ...sub('old'), endedAt: NOW - 6 * 60_000, ok: true },
      ],
    });
    const views = helperViews(l, NOW);
    expect(views.map((v) => [v.helperId, v.row.state, v.visual])).toEqual([
      ['r1', 'running', 'reading'],
      ['f1', 'finished', 'done'],
      ['f2', 'failed', 'error'],
    ]);
    expect(views[0]!.key).toBe(helperKey('ext-lead', 'r1'));
    expect(views[0]!.leadColor).toBe('#74b9e8');
    expect(helperViewByKey([l], helperKey('ext-lead', 'f2'))?.row.state).toBe('failed');
    expect(helperViewByKey([l], helperKey('ext-lead', 'nope'))).toBeNull();
    expect(findHelper(l, 'f1')?.finished?.ok).toBe(true);
  });
});

describe('who gets a desk of their own', () => {
  it('long-running helpers only, as many as the room can draw, oldest first', () => {
    const l = lead({
      subagents: [
        sub('new', { startedAt: NOW - 10_000 }),
        sub('b', { startedAt: NOW - 300_000 }),
        sub('a', { startedAt: NOW - 600_000 }),
        sub('bg', { startedAt: NOW - 1000, who: { background: true } }),
      ],
    });
    const candidates = promotionCandidates([l], NOW);
    expect(candidates.map((c) => c.key)).toEqual(
      ['b', 'a', 'bg'].map((id) => helperKey('ext-lead', id)),
    );
    expect(pickPromoted(candidates, 2, new Set())).toEqual([
      helperKey('ext-lead', 'a'),
      helperKey('ext-lead', 'b'),
    ]);
    expect(pickPromoted(candidates, 0, new Set())).toEqual([]);
  });

  it('keeps the ones already at a desk first, so nobody hops between a desk and a mini', () => {
    const candidates = [
      { key: 'k1', startedAt: 1 },
      { key: 'k2', startedAt: 2 },
      { key: 'k3', startedAt: 3 },
    ];
    expect(pickPromoted(candidates, 2, new Set(['k3']))).toEqual(['k3', 'k1']);
  });

  it("is drawn from a window-only state: its own name and state, the lead's accent and room, nothing to act on", () => {
    const l = lead({}, 'ext-lead');
    const info = sub('r1', { who: { agentType: 'Explore', model: 'sonnet' } });
    const s = helperAgentState(l, info, 'maya');
    expect(isHelperAgent(s)).toBe(true);
    expect(s.config.id).toBe(helperKey('ext-lead', 'r1'));
    expect(s.config.name).toBe('Task r1');
    expect(s.config.role).toBe('helper of proof-lead');
    expect(s.config.color).toBe('#74b9e8');
    expect(s.config.characterId).toBe('maya');
    expect(s.config.external?.cwd).toBe('C:\\work\\app');
    expect(s.config.helper).toEqual({
      leadId: 'ext-lead',
      leadName: 'proof-lead',
      leadColor: '#74b9e8',
      helperId: 'r1',
    });
    expect(s.visual).toBe('reading');
    expect(s.label).toBe('Reading a.ts');
    expect(s.model).toBe('sonnet');
    expect(s.pendingApprovals).toEqual([]);
    expect(s.subagents).toEqual([]);
    expect(helperAgentState(l, info, 'maya', { ok: true }).visual).toBe('done');
    expect(helperAgentState(l, info, 'maya', { ok: false }).visual).toBe('error');
  });
});

describe('counts', () => {
  it('says the lead / helper split', () => {
    expect(countSplitText(1, 8)).toBe('1 agent and 8 helpers');
    expect(countSplitText(3, 0)).toBe('3 agents');
    expect(countSplitText(2, 1)).toBe('2 agents and 1 helper');
  });
});
