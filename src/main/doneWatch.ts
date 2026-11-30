// "Tell me when it's done"

import type { AgentConfig } from '@shared/agent';
import type { AgentEvent } from '@shared/events';
import { approvalWhat, noticeTitle, type NoticeKey } from './noticeGate';
import { openFolder, type OpenFolderDeps, type OpenFolderResult } from './openFolder';

export const DONE_WATCH_BODIES = {
  done: 'Finished',
  error: 'Stopped with an error',
  approval: 'Needs you: approve',
} as const;

export interface DoneWatchDeps {
  getName: (agentId: string) => string | undefined;
  getPlace?: (agentId: string) => string | null;
  /** Called after every change with the watched ids (for appState) */
  onChanged: (ids: string[]) => void;
  notify: (title: string, body: string, onClick: () => void, key: NoticeKey) => void;
  focusAgent: (agentId: string) => void;
}

export class DoneWatch {
  private readonly watched = new Set<string>();

  constructor(private readonly deps: DoneWatchDeps) {}

  list(): string[] {
    return [...this.watched];
  }

  // flips the watch for a known agent and returns the new state; an unknown agent is never watched
  // (false).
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
    let key: NoticeKey | null = null;
    if (e.type === 'turn_end') {
      const failed = e.payload.reason === 'error';
      body = failed ? DONE_WATCH_BODIES.error : DONE_WATCH_BODIES.done;
      key = { agentId: e.agentId, state: failed ? 'error' : 'done', ref: e.turnId };
    } else if (e.type === 'error') {
      body = DONE_WATCH_BODIES.error;
      key = { agentId: e.agentId, state: 'error', ref: e.turnId };
    } else if (e.type === 'tool_request') {
      body = `${DONE_WATCH_BODIES.approval} ${approvalWhat(e.payload)}`;
      key = { agentId: e.agentId, state: 'approval', ref: e.payload.requestId };
    }
    if (body === null || key === null) return;
    const name = this.deps.getName(e.agentId);
    this.watched.delete(e.agentId);
    this.changed();
    if (name === undefined) return;
    const id = e.agentId;
    const title = noticeTitle(name, this.deps.getPlace?.(id));
    this.deps.notify(title, body, () => this.deps.focusAgent(id), key);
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

/** The folder an agent works in */
export function agentFolder(config: FolderConfig): string | null {
  const dir = config.external?.cwd || config.workspacePath;
  return typeof dir === 'string' && dir.length > 0 ? dir : null;
}

/** "Open folder": the path comes from the agent's own config, never from the renderer */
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
