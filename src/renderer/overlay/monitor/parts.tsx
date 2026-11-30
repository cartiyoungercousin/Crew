// Small display pieces the hover card and the drawer share. Display only: nothing here talks to
// main.

import type { CSSProperties } from 'react';
import type { AgentState } from '@shared/agent';
import type { TodoItem } from '@shared/events';
import { todoProgress, type HoverCardModel } from '@shared/monitor';
import { todoText } from '@shared/sessionMonitor';

// The agent's identity mark: a dot in its accent colour.
export function AgentDot({ color }: { color: string }) {
  return (
    <span
      className="mn-dot"
      style={{ ['--accent' as string]: color } as CSSProperties}
      aria-hidden="true"
    />
  );
}

// A thin progress bar with "2/4 done" next to it. Renders nothing for an empty list.
export function TodoProgress({ todos }: { todos: readonly TodoItem[] }) {
  const progress = todoProgress(todos);
  if (progress.total === 0) return null;
  return (
    <div className="mn-progress" title={`${progress.done} of ${progress.total} done`}>
      <span
        className="mn-bar"
        role="progressbar"
        aria-label="To-do progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress.percent}
      >
        <span className="mn-bar-fill" style={{ width: `${progress.percent}%` }} />
      </span>
      <span className="mn-progress-text">
        {progress.done}/{progress.total} done
      </span>
    </div>
  );
}

export function TodoChecklist({ todos, max }: { todos: readonly TodoItem[]; max?: number }) {
  const shown = max === undefined ? todos : todos.slice(0, max);
  const rest = todos.length - shown.length;
  return (
    <ul className="mn-todos" aria-label="To-do list">
      {shown.map((todo, i) => (
        <li key={`${i}:${todo.content}`} data-status={todo.status}>
          <span className="mn-todo-dot" aria-hidden="true" />
          <span>{todoText(todo)}</span>
        </li>
      ))}
      {rest > 0 && <li className="mn-todo-more">and {rest} more</li>}
    </ul>
  );
}

// Mono, wrapped output lines. An error tail is tinted.
export function OutputLines({
  lines,
  tool,
  isError,
  label = 'Output',
}: {
  lines: readonly string[];
  tool: string;
  isError: boolean;
  label?: string;
}) {
  if (lines.length === 0) return null;
  return (
    <div className="mn-output">
      <span className="mn-section">
        {label}
        {tool ? ` · ${tool}` : ''}
      </span>
      <pre data-error={isError ? 'true' : 'false'} tabIndex={0}>
        {lines.join('\n')}
      </pre>
    </div>
  );
}

const TEST_TEXT = { pass: 'Tests pass', fail: 'Tests fail', none: '' } as const;

export function TestMark({
  test,
  command,
}: {
  test: HoverCardModel['test'];
  command: string | null;
}) {
  if (test === 'none') return null;
  return (
    <span className="mn-test" data-test={test} title={command ?? undefined}>
      <span className="mn-test-dot" aria-hidden="true" />
      {TEST_TEXT[test]}
    </span>
  );
}

export function ContextMeter({ context }: { context: NonNullable<HoverCardModel['context']> }) {
  return (
    <span className="mn-context" title={`Context: ${context.label}`}>
      <span
        className="mn-meter"
        role="meter"
        aria-label="Context used"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={context.percent}
      >
        <span
          className="mn-meter-fill"
          data-level={context.level}
          style={{ width: `${context.percent}%` }}
        />
      </span>
      {context.percent}% context
    </span>
  );
}

export function isTerminal(agent: Pick<AgentState, 'config'>): boolean {
  return agent.config.adapter === 'external';
}
