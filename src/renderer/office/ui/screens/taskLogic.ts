// The task inbox's rules

import { isExternalAgent, type AgentState } from '@shared/agent';
import { MAX_TASK_BODY, MAX_TASK_TITLE, type Task } from '@shared/tasks';

export interface TaskGroups {
  inbox: Task[];
  assigned: Task[];
  done: Task[];
}

/** The three groups, newest card first in each */
export function groupTasks(tasks: readonly Task[]): TaskGroups {
  const sorted = [...tasks].sort((a, b) => b.createdAt - a.createdAt);
  return {
    inbox: sorted.filter((t) => t.status === 'inbox'),
    assigned: sorted.filter((t) => t.status === 'assigned'),
    done: sorted.filter((t) => t.status === 'done'),
  };
}

export type DropRefusal = 'missing' | 'terminal' | 'busy';

export type DropCheck = { ok: true } | { ok: false; reason: DropRefusal };

export function dropCheck(
  agent: Pick<AgentState, 'config' | 'busy'> | null | undefined,
): DropCheck {
  if (!agent) return { ok: false, reason: 'missing' };
  if (isExternalAgent(agent)) return { ok: false, reason: 'terminal' };
  if (agent.busy) return { ok: false, reason: 'busy' };
  return { ok: true };
}

export function refusalText(reason: DropRefusal, name: string): string {
  if (reason === 'terminal') return `${name} runs in a terminal and cannot be given a card.`;
  if (reason === 'busy') return `${name} is busy. Assign the card when it is done.`;
  return 'That agent is not in the office any more.';
}

export const canAddCard = (title: string): boolean => {
  const clean = title.trim();
  return clean !== '' && clean.length <= MAX_TASK_TITLE;
};

export const clampTitle = (text: string): string => text.slice(0, MAX_TASK_TITLE);
export const clampBody = (text: string): string => text.slice(0, MAX_TASK_BODY);

export function onItLabel(agentName: string | null): string {
  return `On it: ${agentName ?? 'Removed agent'}`;
}

export const assignQuestion = (title: string, agentName: string): string =>
  `Assign “${title}” to ${agentName}?`;

export const assignCostLine = (agentName: string): string => `This starts 1 turn for ${agentName}.`;

// Whether an edit changes anything (and still has a title), so Save stays quiet otherwise.
export function editChanged(
  task: Pick<Task, 'title' | 'body'>,
  title: string,
  body: string,
): boolean {
  const t = title.trim();
  return t !== '' && (t !== task.title || body.trim() !== task.body.trim());
}
