import { describe, expect, it } from 'vitest';
import type { AgentState, SubagentInfo } from './agent';
import { elapsedText, externalInfoLines, subagentLine } from './externalInfo';

const sub = (over: Partial<SubagentInfo> = {}): SubagentInfo => ({
  id: 'u1',
  description: 'Review the diff',
  visual: 'thinking',
  label: '',
  ...over,
});

const session = (external: Record<string, unknown>, subagents: SubagentInfo[] = []): AgentState =>
  ({
    config: {
      id: 'ext-a',
      adapter: 'external',
      external: { sessionId: 'a', cwd: '/w', ...external },
    },
    subagents,
  }) as unknown as AgentState;

describe('subagentLine', () => {
  it('shows the type and what it is doing when no definition is known', () => {
    expect(subagentLine(sub({ who: { agentType: 'Explore' } }))).toMatchObject({
      id: 'u1',
      title: 'Explore',
      detail: 'Review the diff',
    });
    expect(subagentLine(sub())).toMatchObject({ title: 'Subagent', detail: 'Review the diff' });
  });

  it('a given name comes first, and the project definition replaces the description', () => {
    const line = subagentLine(
      sub({
        who: {
          agentType: 'code-reviewer',
          name: 'Rita',
          definition: { name: 'code-reviewer', description: 'Reviews diffs for bugs' },
        },
      }),
    );
    expect(line.title).toBe('Rita (code-reviewer)');
    expect(line.detail).toBe('Reviews diffs for bugs');
    const other = subagentLine(
      sub({
        who: { agentType: 'rev', definition: { name: 'Reviewer', description: 'Checks diffs' } },
      }),
    );
    expect(other.detail).toBe('Reviewer: Checks diffs');
  });

  it('a name equal to the type is not repeated, and an identical detail is dropped', () => {
    expect(
      subagentLine(sub({ description: 'qa', who: { agentType: 'qa', name: 'qa' } })),
    ).toMatchObject({
      title: 'qa',
      detail: '',
    });
  });
});

describe('externalInfoLines', () => {
  it('is null for an agent that is not a terminal session', () => {
    expect(
      externalInfoLines({
        config: { adapter: 'claude-cli' },
        subagents: [],
      } as unknown as AgentState),
    ).toBeNull();
  });

  it('says how Crew knows the session, where the name came from, the team and the subagents', () => {
    const info = externalInfoLines(
      session(
        {
          seen: 'transcript',
          nameSource: 'title',
          team: [{ name: 'lead', agentType: 'team-lead' }, { name: 'researcher' }],
        },
        [sub({ who: { agentType: 'Explore' } })],
      ),
    );
    expect(info).toMatchObject({
      transcriptOnly: true,
      nameLine: 'Named from its own title. Renaming changes the name in Crew only.',
      team: ['lead (team-lead)', 'researcher'],
    });
    expect(info?.subagents).toHaveLength(1);
  });

  it('a hook session is not "transcript only"; a missing source reads as the folder', () => {
    const info = externalInfoLines(session({ seen: 'hook' }));
    expect(info?.transcriptOnly).toBe(false);
    expect(info?.nameLine).toMatch(/Named from its folder/);
    expect(info?.team).toEqual([]);
  });
});

describe('running helpers and background tasks', () => {
  it('says the model, background and when it began', () => {
    const line = subagentLine(
      sub({
        who: { agentType: 'general-purpose', model: 'fable', background: true, startedAt: 5 },
      }),
    );
    expect(line).toMatchObject({ model: 'fable', background: true, startedAt: 5 });
  });

  it('lists the background commands a session has running', () => {
    const info = externalInfoLines(
      session({
        sessionId: 's',
        cwd: 'C:\\p',
        seen: 'transcript',
        background: [{ id: 't', description: 'Bisect Theorem 6.4 by stage', startedAt: 7 }],
      }),
    );
    expect(info?.background).toEqual([
      { id: 't', description: 'Bisect Theorem 6.4 by stage', startedAt: 7 },
    ]);
  });

  it('elapsed time reads plainly', () => {
    expect(elapsedText(0, 10_000)).toBe('just started');
    expect(elapsedText(0, 4 * 60_000)).toBe('4 min');
    expect(elapsedText(0, 60 * 60_000)).toBe('1 h');
    expect(elapsedText(0, 125 * 60_000)).toBe('2 h 5 min');
  });
});
