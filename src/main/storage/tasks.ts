// Rows of the `tasks` table (migration 10). All SQL for them lives here.

import type { Task, TaskStatus } from '@shared/tasks';
import type { Db } from './types';

interface Raw {
  id: string;
  title: string;
  body: string;
  created_at: number;
  status: TaskStatus;
  agent_id: string | null;
  turn_id: string | null;
}

const COLUMNS = 'id, title, body, created_at, status, agent_id, turn_id';

const toTask = (r: Raw): Task => ({
  id: r.id,
  title: r.title,
  body: r.body,
  createdAt: r.created_at,
  status: r.status,
  agentId: r.agent_id,
  turnId: r.turn_id,
});

/** Oldest first: the inbox is a queue the user works through */
export function listTasks(db: Db): Task[] {
  return db.all<Raw>(`SELECT ${COLUMNS} FROM tasks ORDER BY created_at, rowid`).map(toTask);
}

export function getTask(db: Db, id: string): Task | null {
  const raw = db.all<Raw>(`SELECT ${COLUMNS} FROM tasks WHERE id = ?`, [id])[0];
  return raw ? toTask(raw) : null;
}

export function insertTask(db: Db, task: Task): void {
  db.run(`INSERT INTO tasks (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?)`, [
    task.id,
    task.title,
    task.body,
    task.createdAt,
    task.status,
    task.agentId,
    task.turnId,
  ]);
}

export function updateTaskText(db: Db, id: string, title: string, body: string): void {
  db.run('UPDATE tasks SET title = ?, body = ? WHERE id = ?', [title, body, id]);
}

export function setTaskState(
  db: Db,
  id: string,
  status: TaskStatus,
  agentId: string | null,
  turnId: string | null,
): void {
  db.run('UPDATE tasks SET status = ?, agent_id = ?, turn_id = ? WHERE id = ?', [
    status,
    agentId,
    turnId,
    id,
  ]);
}

export function deleteTask(db: Db, id: string): void {
  db.run('DELETE FROM tasks WHERE id = ?', [id]);
}

export function resetAssignedTasks(db: Db): number {
  const n =
    db.all<{ n: number }>("SELECT COUNT(*) AS n FROM tasks WHERE status = 'assigned'")[0]?.n ?? 0;
  if (n > 0) {
    db.run(
      "UPDATE tasks SET status = 'inbox', agent_id = NULL, turn_id = NULL WHERE status = 'assigned'",
    );
  }
  return n;
}
