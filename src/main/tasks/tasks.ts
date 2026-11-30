import { randomUUID } from 'node:crypto';
import type { AgentEvent } from '@shared/events';
import type { SendMessageResult, SimpleResult } from '@shared/ipc';
import type { TaskGithub } from '@shared/github';
import {
  MAX_TASK_BODY,
  MAX_TASK_TITLE,
  taskMessage,
  type AssignTaskResult,
  type CreateTaskInput,
  type Task,
  type TaskResult,
  type UpdateTaskPatch,
} from '@shared/tasks';
import type { UserActionTicket } from '../agents/tickets';
import { logError } from '../log';
import type { Db } from '../storage';
import {
  deleteTask,
  getTask,
  insertTask,
  listTasks,
  resetAssignedTasks,
  setTaskState,
  updateTaskText,
} from '../storage/tasks';

export const MAX_TASKS = 500;
const RECENT_ENDS = 50;

export interface TaskAgentView {
  adapter: string;
  busy: boolean;
}

export interface TaskGithubLink {
  cardOf(taskId: string): TaskGithub | undefined;
  edited(taskId: string): void;
  removed(taskId: string): void;
}

export interface IntakeOps {
  get(taskId: string): Task | null;
  add(title: string, body: string): Task | null;
  edit(taskId: string, title: string, body: string): void;
  room(): number;
}

export interface TaskServiceOptions {
  db: Db;
  getAgent: (agentId: string) => TaskAgentView | undefined;
  agents: { startTurn(agentId: string, text: string, ticket: UserActionTicket): SendMessageResult };
  // called with every card after any change.
  onChanged: (tasks: Task[]) => void;
  github?: TaskGithubLink;
  now?: () => number;
  newId?: () => string;
}

export class TaskService {
  private readonly now: () => number;
  private readonly ended = new Map<string, 'done' | 'other'>();
  private disposed = false;

  constructor(private readonly options: TaskServiceOptions) {
    this.now = options.now ?? Date.now;
    // No turn survives a restart, so nothing can still be "assigned"
    try {
      resetAssignedTasks(options.db);
    } catch (error) {
      logError('could not reset assigned tasks:', error);
    }
  }

  // A card with what is known about its GitHub issue, if it has one.
  private withGithub(task: Task): Task {
    const github = this.options.github?.cardOf(task.id);
    return github ? { ...task, github } : task;
  }

  list(): Task[] {
    try {
      return listTasks(this.options.db).map((t) => this.withGithub(t));
    } catch (error) {
      logError('could not list tasks:', error);
      return [];
    }
  }

  create(input: CreateTaskInput): TaskResult {
    const title = (input.title ?? '').trim();
    const body = (input.body ?? '').trim();
    if (title === '') return { ok: false, error: 'Give the task a title.' };
    if (title.length > MAX_TASK_TITLE) return { ok: false, error: 'That title is too long.' };
    if (body.length > MAX_TASK_BODY) return { ok: false, error: 'That description is too long.' };
    try {
      if (this.list().length >= MAX_TASKS) {
        return { ok: false, error: 'The inbox is full. Delete some finished cards first.' };
      }
      const task: Task = {
        id: this.options.newId?.() ?? randomUUID(),
        title,
        body,
        createdAt: this.now(),
        status: 'inbox',
        agentId: null,
        turnId: null,
      };
      insertTask(this.options.db, task);
      this.notify();
      return { ok: true, task };
    } catch (error) {
      logError('could not create the task:', error);
      return { ok: false, error: 'Could not save the task.' };
    }
  }

  update(id: string, patch: UpdateTaskPatch): TaskResult {
    const task = getTask(this.options.db, id);
    if (!task) return { ok: false, error: 'That task is gone.' };
    const title = patch.title !== undefined ? patch.title.trim() : task.title;
    const body = patch.body !== undefined ? patch.body.trim() : task.body;
    if (title === '') return { ok: false, error: 'Give the task a title.' };
    if (title.length > MAX_TASK_TITLE) return { ok: false, error: 'That title is too long.' };
    if (body.length > MAX_TASK_BODY) return { ok: false, error: 'That description is too long.' };
    if (patch.status !== undefined && task.status === 'assigned') {
      return { ok: false, error: 'This task is being worked on. Stop the agent first.' };
    }
    try {
      updateTaskText(this.options.db, id, title, body);
      if (title !== task.title || body !== task.body) this.options.github?.edited(id);
      if (patch.status !== undefined && patch.status !== task.status) {
        setTaskState(this.options.db, id, patch.status, null, null);
      }
      this.notify();
      return { ok: true, task: this.withGithub(getTask(this.options.db, id)!) };
    } catch (error) {
      logError('could not update the task:', error);
      return { ok: false, error: 'Could not save the task.' };
    }
  }

  delete(id: string): SimpleResult {
    const task = getTask(this.options.db, id);
    if (!task) return { ok: false, error: 'That task is gone.' };
    if (task.status === 'assigned') {
      return { ok: false, error: 'This task is being worked on. Stop the agent first.' };
    }
    try {
      deleteTask(this.options.db, id);
      this.options.github?.removed(id);
      this.notify();
      return { ok: true };
    } catch (error) {
      logError('could not delete the task:', error);
      return { ok: false, error: 'Could not delete the task.' };
    }
  }

  checkAssign(
    taskId: string,
    agentId: string,
  ): { ok: true; task: Task } | { ok: false; error: string } {
    const task = getTask(this.options.db, taskId);
    if (!task) return { ok: false, error: 'That task is gone.' };
    const card = this.withGithub(task);
    if (card.status !== 'inbox') {
      return {
        ok: false,
        error:
          task.status === 'done'
            ? 'This task is already done.'
            : 'This task is already with an agent.',
      };
    }
    const agent = this.options.getAgent(agentId);
    if (!agent) return { ok: false, error: 'Unknown agent.' };
    if (agent.adapter === 'external') {
      return { ok: false, error: 'A terminal session cannot be given tasks from Crew.' };
    }
    if (agent.busy)
      return { ok: false, error: 'That agent is busy. Drop the card on someone who is free.' };
    if (card.github?.closed) return { ok: false, error: 'That issue is closed on GitHub.' };
    return { ok: true, task: card };
  }

  assign(taskId: string, agentId: string, ticket: UserActionTicket): AssignTaskResult {
    const checked = this.checkAssign(taskId, agentId);
    if (!checked.ok) return checked;
    const started = this.options.agents.startTurn(agentId, taskMessage(checked.task), ticket);
    if (!started.ok) return { ok: false, error: started.error };
    const finished = this.ended.get(started.turnId);
    if (finished !== undefined) {
      // The turn already ended while we were returning (a very fast or failing turn).
      setTaskState(this.options.db, taskId, finished === 'done' ? 'done' : 'inbox', null, null);
      this.ended.delete(started.turnId);
    } else {
      setTaskState(this.options.db, taskId, 'assigned', agentId, started.turnId);
    }
    this.notify();
    return {
      ok: true,
      task: this.withGithub(getTask(this.options.db, taskId)!),
      turnId: started.turnId,
    };
  }

  handleEvent(event: AgentEvent): void {
    if (this.disposed || event.type !== 'turn_end') return;
    const assigned = this.list().find((t) => t.status === 'assigned' && t.turnId === event.turnId);
    if (!assigned) {
      this.ended.set(event.turnId, event.payload.reason === 'done' ? 'done' : 'other');
      if (this.ended.size > RECENT_ENDS)
        this.ended.delete(this.ended.keys().next().value as string);
      return;
    }
    // done = finished. Anything else (error, stopped, denied) puts the card back for the user to
    // reassign.
    if (event.payload.reason === 'done')
      setTaskState(this.options.db, assigned.id, 'done', assigned.agentId, null);
    else setTaskState(this.options.db, assigned.id, 'inbox', null, null);
    this.notify();
  }

  agentRemoved(agentId: string): void {
    let changed = false;
    for (const task of this.list()) {
      if (task.agentId === agentId && task.status === 'assigned') {
        setTaskState(this.options.db, task.id, 'inbox', null, null);
        changed = true;
      }
    }
    if (changed) this.notify();
  }

  applyIntake(work: (ops: IntakeOps) => void): void {
    const { db } = this.options;
    let changed = false;
    let count = this.list().length;
    const ops: IntakeOps = {
      get: (id) => getTask(db, id),
      room: () => Math.max(0, MAX_TASKS - count),
      add: (title, body) => {
        if (count >= MAX_TASKS) return null;
        const task: Task = {
          id: this.options.newId?.() ?? randomUUID(),
          title: title.slice(0, MAX_TASK_TITLE),
          body: body.slice(0, MAX_TASK_BODY),
          createdAt: this.now(),
          status: 'inbox',
          agentId: null,
          turnId: null,
        };
        insertTask(db, task);
        count += 1;
        changed = true;
        return task;
      },
      edit: (id, title, body) => {
        updateTaskText(db, id, title.slice(0, MAX_TASK_TITLE), body.slice(0, MAX_TASK_BODY));
        changed = true;
      },
    };
    try {
      work(ops);
    } catch (error) {
      logError('GitHub intake failed part-way:', error);
    }
    if (changed) this.notify();
  }

  // Tell the windows the cards changed without a row changing (a card's GitHub marks changed).
  refresh(): void {
    this.notify();
  }

  dispose(): void {
    this.disposed = true;
  }

  private notify(): void {
    if (!this.disposed) this.options.onChanged(this.list());
  }
}
