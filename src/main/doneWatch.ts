// "Tell me when it's done"

import type { AgentConfig } from '@shared/agent';
import type { AgentEvent } from '@shared/events';
import { openFolder, type OpenFolderDeps, type OpenFolderResult } from './openFolder';

export const DONE_WATCH_BODIES = {
  done: 'Finished',
  error: 'Stopped with an error',
  approval: 'Needs your approval',
} as const;

export interface DoneWatchDeps {
  getName: (agentId: string) => string | undefined;
  onChanged: (ids: string[]) => void;
  notify: (title: string, body: string, onClick: () => void) => void;
  focusAgent: (agentId: string) => void;
}

export class DoneWatch {
  private readonly watched = new Set<string>();

  constructor(private readonly deps: DoneWatchDeps) {}

  list(): string[] {
    return [...this.watched];
  }

  toggle(agentId: string): boolean {
    if (this.watched.has(agentId)) {
      this.watched.delete(agentId);
      this.changed();
      return false;
    }
    if (this.deps.getName(agentId) === undefined) return false;
    this.watched.add(agentId);
    this.changed();
    return true;
  }

  handleEvent(e: AgentEvent): void {
    if (e.parentId || !this.watched.has(e.agentId)) return;
    let body: string | null = null;
    if (e.type === 'turn_end')
      body = e.payload.reason === 'error' ? DONE_WATCH_BODIES.error : DONE_WATCH_BODIES.done;
    else if (e.type === 'error') body = DONE_WATCH_BODIES.error;
    else if (e.type === 'tool_request') body = DONE_WATCH_BODIES.approval;
    if (body === null) return;
    const name = this.deps.getName(e.agentId);
    this.watched.delete(e.agentId);
    this.changed();
    if (name === undefined) return;
    const id = e.agentId;
    this.deps.notify(name, body, () => this.deps.focusAgent(id));
  }

  agentsChanged(ids: readonly string[]): void {
    const present = new Set(ids);
    let removed = false;
    for (const id of [...this.watched]) {
      if (!present.has(id)) {
        this.watched.delete(id);
        removed = true;
      }
    }
    if (removed) this.changed();
  }

  private changed(): void {
    this.deps.onChanged(this.list());
  }
}

type FolderConfig = Pick<AgentConfig, 'workspacePath' | 'external'>;

export function agentFolder(config: FolderConfig): string | null {
  const dir = config.external?.cwd || config.workspacePath;
  return typeof dir === 'string' && dir.length > 0 ? dir : null;
}

export async function openAgentFolder(
  agentId: string,
  getConfig: (agentId: string) => FolderConfig | undefined,
  deps: OpenFolderDeps,
): Promise<OpenFolderResult> {
  const config = getConfig(agentId);
  if (!config) return { ok: false, error: 'That agent is gone.' };
  const dir = agentFolder(config);
  if (!dir) return { ok: false, error: 'This agent has no folder.' };
  return openFolder(dir, deps);
}
