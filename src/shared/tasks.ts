import { githubIssueMessage, type TaskGithub } from './github';

export type TaskStatus = 'inbox' | 'assigned' | 'done';

export interface Task {
  id: string;
  title: string;
  body: string;
  createdAt: number;
  status: TaskStatus;
  agentId: string | null;
  turnId: string | null;
  github?: TaskGithub;
}

export interface CreateTaskInput {
  title: string;
  body?: string;
}

// What the user can change on a card. `status` only moves a card between inbox and done by hand.
export interface UpdateTaskPatch {
  title?: string;
  body?: string;
  status?: 'inbox' | 'done';
}

export type TaskResult = { ok: true; task: Task } | { ok: false; error: string };
export type AssignTaskResult =
  { ok: true; task: Task; turnId: string } | { ok: false; error: string };

export const MAX_TASK_TITLE = 200;
export const MAX_TASK_BODY = 20_000;

export function taskMessage(task: Pick<Task, 'title' | 'body' | 'github'>): string {
  if (task.github) return githubIssueMessage(task.github, task.title, task.body);
  const body = task.body.trim();
  return body === '' ? task.title : `${task.title}\n\n${body}`;
}
