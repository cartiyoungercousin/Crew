// the live plan checklist pinned at the top of an agent's chat

import type { TodoItem, TodoStatus } from './events';

export const PLAN_COLLAPSE_AFTER = 5;

export interface PlanItemView {
  key: string;
  // The words to show: the present-tense form while the step is in progress.
  label: string;
  // The words as the agent wrote the step (for the tooltip).
  content: string;
  status: TodoStatus;
  index: number;
}

export interface PlanView {
  items: PlanItemView[];
  done: number;
  total: number;
  percent: number;
  /** The first step in progress (else the first one not done). Null when everything is done. */
  current: PlanItemView | null;
  allDone: boolean;
  summary: string;
  longList: boolean;
}

export function sameTodos(
  a: readonly TodoItem[] | undefined,
  b: readonly TodoItem[] | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((t, i) => {
    const u = b[i]!;
    return (
      t.content === u.content &&
      t.status === u.status &&
      t.activeForm === u.activeForm &&
      t.id === u.id
    );
  });
}

export function planLabel(todo: Pick<TodoItem, 'status' | 'content' | 'activeForm'>): string {
  return todo.status === 'in_progress' && todo.activeForm ? todo.activeForm : todo.content;
}

// "3/7 done".
export const planSummary = (done: number, total: number): string => `${done}/${total} done`;

export function planKeys(todos: readonly TodoItem[]): string[] {
  const seen = new Map<string, number>();
  return todos.map((t) => {
    if (t.id !== undefined) return `id:${t.id}`;
    const n = seen.get(t.content) ?? 0;
    seen.set(t.content, n + 1);
    return `c:${t.content}#${n}`;
  });
}

export function buildPlanView(todos: readonly TodoItem[] | undefined): PlanView | null {
  if (!todos || todos.length === 0) return null;
  const keys = planKeys(todos);
  const items: PlanItemView[] = todos.map((t, index) => ({
    key: keys[index]!,
    label: planLabel(t),
    content: t.content,
    status: t.status,
    index,
  }));
  const done = items.filter((i) => i.status === 'completed').length;
  const total = items.length;
  const current =
    items.find((i) => i.status === 'in_progress') ??
    items.find((i) => i.status === 'pending') ??
    null;
  return {
    items,
    done,
    total,
    percent: Math.round((done / total) * 100),
    current,
    allDone: done === total,
    summary: planSummary(done, total),
    longList: total > PLAN_COLLAPSE_AFTER,
  };
}

export function isExpanded(view: PlanView, userChoice: boolean | null): boolean {
  if (!view.longList) return true;
  return userChoice ?? false;
}

export function planHeadline(view: PlanView): string {
  if (view.allDone) return 'All steps done';
  return view.current?.label ?? '';
}
