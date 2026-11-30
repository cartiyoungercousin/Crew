// "Tell me when it's done"

import type { AgentConfig } from '@shared/agent';
import type { AgentEvent } from '@shared/events';
import { approvalWhat, noticeTitle, type NoticeKey } from './noticeGate';
import { openFolder, type OpenFolderDeps, type OpenFolderResult } from './openFolder';

export const DONE_WATCH_BODIES = {
  done: 'Finished',
  stopped: 'Stopped before it finished',
  error: 'Stopped with an error',
  approval: 'Needs you: approve',
  // A session Crew only watches is at a prompt of its own.
  waiting: 'Needs you: it waits for an answer in its own window',
} as const;

export interface DoneWatchDeps {
  // The agent's name, or undefined when it does not exist (anymore).
  getName: (agentId: string) => string | undefined;
  getPlace?: (agentId: string) => string | null;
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
    if (e.replay || !this.watched.has(e.agentId)) return;
    // A helper's own end or error is not the agent's
    if (e.parentId && e.type !== 'tool_request') return;
    let body: string | null = null;
    let key: NoticeKey | null = null;
    if (e.type === 'turn_end') {
      const failed = e.payload.reason === 'error';
      body = failed
        ? DONE_WATCH_BODIES.error
        : e.payload.reason === 'stopped'
          ? DONE_WATCH_BODIES.stopped
          : DONE_WATCH_BODIES.done;
      key = { agentId: e.agentId, state: failed ? 'error' : 'done', ref: e.turnId };
    } else if (e.type === 'error') {
      body = DONE_WATCH_BODIES.error;
      key = { agentId: e.agentId, state: 'error', ref: e.turnId };
    } else if (e.type === 'tool_request') {
      body = `${DONE_WATCH_BODIES.approval} ${approvalWhat(e.payload)}`;
      key = { agentId: e.agentId, state: 'approval', ref: e.payload.requestId };
    } else if (e.type === 'terminal_wait' && e.payload.waiting) {
      body = DONE_WATCH_BODIES.waiting;
      key = { agentId: e.agentId, state: 'approval', ref: e.payload.waitId };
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
