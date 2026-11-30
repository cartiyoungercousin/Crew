// Always-allow rules belong to a project folder, not to one agent

import { comparablePath } from '@shared/paths';

export interface PermissionAgent {
  id: string;
  name: string;
  workspacePath: string;
}

export interface WorkspaceGroup {
  // Folder spelling used to compare ("c:/users/me/app").
  key: string;
  // The folder as the first agent spells it.
  workspace: string;
  agentId: string;
  // Names of every agent working in the folder, in the order given.
  agentNames: string[];
}

export function groupByWorkspace(agents: readonly PermissionAgent[]): WorkspaceGroup[] {
  const groups = new Map<string, WorkspaceGroup>();
  for (const agent of agents) {
    if (agent.workspacePath.trim() === '') continue;
    const key = comparablePath(agent.workspacePath);
    const existing = groups.get(key);
    if (existing) existing.agentNames.push(agent.name);
    else {
      groups.set(key, {
        key,
        workspace: agent.workspacePath,
        agentId: agent.id,
        agentNames: [agent.name],
      });
    }
  }
  return [...groups.values()];
}
