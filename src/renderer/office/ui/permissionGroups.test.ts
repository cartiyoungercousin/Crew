import { describe, expect, it } from 'vitest';
import { groupByWorkspace } from './permissionGroups';

const agent = (id: string, name: string, workspacePath: string) => ({ id, name, workspacePath });

describe('groupByWorkspace', () => {
  it('lists each folder once, with every agent that works in it', () => {
    const groups = groupByWorkspace([
      agent('a', 'Scout', String.raw`C:\Projects\App`),
      agent('b', 'Writer', String.raw`C:\Projects\Docs`),
      agent('c', 'Maya', 'c:/projects/app/'),
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({
      workspace: String.raw`C:\Projects\App`,
      agentId: 'a',
      agentNames: ['Scout', 'Maya'],
    });
    expect(groups[1]).toMatchObject({ agentId: 'b', agentNames: ['Writer'] });
  });

  it('skips agents without a folder and handles no agents', () => {
    expect(groupByWorkspace([])).toEqual([]);
    expect(groupByWorkspace([agent('a', 'Scout', '  ')])).toEqual([]);
  });
});
