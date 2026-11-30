import { describe, expect, it } from 'vitest';
import type { WorkflowRunView } from '@shared/workflow';
import { withLiveNames } from './liveNames';
import { pillText } from './WorkflowPills';

const run = (): WorkflowRunView =>
  ({
    id: 'r1',
    workflowName: 'Docs',
    status: 'running',
    currentStep: 0,
    steps: [
      { position: 0, agentId: 'a', agentName: 'Scout', status: 'running' },
      { position: 1, agentId: 'b', agentName: 'Maya', status: 'pending' },
    ],
  }) as unknown as WorkflowRunView;

describe('withLiveNames', () => {
  it('shows the agent’s current name in every step of a run that started before the rename', () => {
    const renamed = withLiveNames(run(), new Map([['a', 'Pathfinder']]));
    expect(renamed.steps.map((s) => s.agentName)).toEqual(['Pathfinder', 'Maya']);
    expect(pillText(renamed)).toBe('Pathfinder → Maya · step 1/2');
  });

  it('accepts the agent list as well, and keeps the stored name for an agent that is gone', () => {
    const live = withLiveNames(run(), [{ config: { id: 'b', name: 'Mae' } }]);
    expect(live.steps.map((s) => s.agentName)).toEqual(['Scout', 'Mae']);
  });

  it('returns the very same run when nothing changed', () => {
    const r = run();
    expect(withLiveNames(r, new Map([['a', 'Scout']]))).toBe(r);
  });
});
