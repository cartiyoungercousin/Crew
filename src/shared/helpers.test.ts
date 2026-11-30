import { describe, expect, it } from 'vitest';
import type { FinishedSubagent, SubagentInfo } from './agent';
import { characterSlots, FINISHED_FADE_MS, helperCountText, helperRows } from './helpers';

const sub = (id: string, over: Partial<SubagentInfo> = {}): SubagentInfo => ({
  id,
  description: `Helper ${id}`,
  visual: 'thinking',
  label: '',
  ...over,
});
const done = (id: string, endedAt: number, ok = true, over: Partial<SubagentInfo> = {}) =>
  ({ ...sub(id, over), endedAt, ok }) as FinishedSubagent;

describe('helperRows', () => {
  it('lists running helpers with type, model, background flag and start time', () => {
    const rows = helperRows({
      subagents: [
        sub('a', {
          description: 'R1: engine',
          who: { agentType: 'general-purpose', model: 'fable', background: true, startedAt: 5 },
        }),
      ],
    });
    expect(rows).toEqual([
      {
        id: 'a',
        parentId: null,
        depth: 0,
        title: 'general-purpose',
        detail: 'R1: engine',
        model: 'fable',
        background: true,
        state: 'running',
        startedAt: 5,
        visual: 'thinking',
        label: '',
      },
    ]);
  });

  it('nests a helper under its parent, and keeps order: running first, then finished (newest first)', () => {
    const rows = helperRows({
      subagents: [sub('child', { who: { parentId: 'root' } }), sub('root'), sub('other')],
      finishedSubagents: [done('old', 10), done('newer', 20, false)],
    });
    expect(rows.map((r) => [r.id, r.depth, r.state])).toEqual([
      ['root', 0, 'running'],
      ['child', 1, 'running'],
      ['other', 0, 'running'],
      ['newer', 0, 'failed'],
      ['old', 0, 'finished'],
    ]);
    expect(rows.find((r) => r.id === 'child')?.parentId).toBe('root');
  });

  it('a parent that is not in the list (it finished long ago) leaves the helper at the top level', () => {
    const rows = helperRows({ subagents: [sub('x', { who: { parentId: 'gone' } })] });
    expect(rows[0]).toMatchObject({ depth: 0, parentId: null });
  });

  it('a nested helper whose parent already finished is listed right under it', () => {
    const rows = helperRows({
      subagents: [sub('kid', { who: { parentId: 'dad' } })],
      finishedSubagents: [done('dad', 5)],
    });
    expect(rows.map((r) => [r.id, r.depth])).toEqual([
      ['dad', 0],
      ['kid', 1],
    ]);
  });

  it('finished helpers fade out after a few minutes (only when a clock is given)', () => {
    const agent = { subagents: [], finishedSubagents: [done('a', 1000)] };
    expect(helperRows(agent, 1000 + FINISHED_FADE_MS - 1)).toHaveLength(1);
    expect(helperRows(agent, 1000 + FINISHED_FADE_MS + 1)).toHaveLength(0);
    expect(helperRows(agent)).toHaveLength(1);
  });

  it('a helper that is running again is not also listed as finished, and a cycle does not loop', () => {
    const rows = helperRows({
      subagents: [sub('a', { who: { parentId: 'b' } }), sub('b', { who: { parentId: 'a' } })],
      finishedSubagents: [done('a', 1)],
    });
    expect(rows.map((r) => r.id).sort()).toEqual(['a', 'b']);
  });
});

describe('counts and character slots', () => {
  it('says how many helpers run', () => {
    expect(helperCountText(0)).toBe('');
    expect(helperCountText(1)).toBe('1 helper');
    expect(helperCountText(2)).toBe('2 helpers');
  });

  it('gives 2 to 5 helpers their own character; six or more become four and a +N slot', () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => i);
    expect(characterSlots(ids(2))).toEqual({ shown: [0, 1], more: 0 });
    expect(characterSlots(ids(5)).more).toBe(0);
    expect(characterSlots(ids(5)).shown).toHaveLength(5);
    const six = characterSlots(ids(6));
    expect(six.shown).toHaveLength(4);
    expect(six.more).toBe(2);
  });
});
