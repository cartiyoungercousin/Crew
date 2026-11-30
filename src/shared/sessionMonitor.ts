import type { AgentState, ContextInfo, LastTest, UsageLimitInfo } from './agent';
import type { TodoItem } from './events';
import { modelLabel } from './models';
import { formatResetTime } from './usageLimit';

export function formatWindow(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return '0';
  if (tokens >= 1_000_000) {
    const millions = tokens / 1_000_000;
    return `${Number.isInteger(millions) ? millions : millions.toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (tokens >= 1000) return `${Math.round(tokens / 1000)}k`;
  return String(Math.round(tokens));
}

export function contextPercent(context: ContextInfo): number {
  if (!(context.window > 0)) return 0;
  return Math.max(0, Math.min(100, Math.round((context.used / context.window) * 100)));
}

export function contextLabel(context: ContextInfo): string {
  return `${contextPercent(context)}% of ${formatWindow(context.window)}`;
}

export type ContextLevel = 'ok' | 'warn' | 'high';

export function contextLevel(context: ContextInfo): ContextLevel {
  const percent = contextPercent(context);
  return percent >= 90 ? 'high' : percent >= 70 ? 'warn' : 'ok';
}

export function shortModel(model: string): string {
  return modelLabel(model);
}

export function todoSummary(todos: readonly TodoItem[]): string {
  if (todos.length === 0) return 'none yet';
  const done = todos.filter((t) => t.status === 'completed').length;
  return `${done}/${todos.length} done`;
}

export function todoText(todo: TodoItem): string {
  return todo.status === 'in_progress' && todo.activeForm ? todo.activeForm : todo.content;
}

export function limitText(limit: UsageLimitInfo, now: number): string {
  const when =
    limit.resetsAt === undefined ? '' : ` · resets ${formatResetTime(limit.resetsAt, now)}`;
  const base = limit.status === 'rejected' ? 'Usage limit reached' : 'Close to your usage limit';
  const kind =
    limit.limitType === 'five_hour'
      ? ' (5-hour)'
      : limit.limitType === 'seven_day'
        ? ' (weekly)'
        : '';
  return `${base}${kind}${when}`;
}

// "✓ npm test" / "✗ npm test".
export function testText(test: LastTest): string {
  return `${test.passed ? '✓' : '✗'} ${test.command}`;
}

/** "Compacted 14:05" */
export function compactionText(agent: Pick<AgentState, 'compacting' | 'lastCompactionTs'>): string {
  if (agent.compacting) return 'Compacting…';
  if (agent.lastCompactionTs === null) return '';
  const at = new Date(agent.lastCompactionTs);
  const clock = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  return `Compacted ${clock}`;
}

export function hasMonitorData(
  agent: Pick<
    AgentState,
    | 'todos'
    | 'outputTail'
    | 'model'
    | 'context'
    | 'compacting'
    | 'lastCompactionTs'
    | 'limit'
    | 'lastTest'
  >,
): boolean {
  return (
    agent.todos.length > 0 ||
    agent.outputTail !== null ||
    agent.model !== null ||
    agent.context !== null ||
    agent.compacting ||
    agent.lastCompactionTs !== null ||
    agent.limit !== null ||
    agent.lastTest !== null
  );
}
