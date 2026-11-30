import { useEffect, useRef } from 'react';
import type { AgentState } from '@shared/agent';
import type { TodoItem } from '@shared/events';
import {
  compactionText,
  contextLabel,
  contextLevel,
  contextPercent,
  hasMonitorData,
  limitText,
  testText,
  todoSummary,
  todoText,
} from '@shared/sessionMonitor';
import { modelLabel } from '@shared/models';
import './sessionMonitor.css';

function TodoBox({ status }: { status: TodoItem['status'] }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = status === 'in_progress';
  }, [status]);
  return (
    <input
      ref={ref}
      type="checkbox"
      className="sm-box"
      checked={status === 'completed'}
      readOnly
      disabled
      tabIndex={-1}
      aria-label={status.replace('_', ' ')}
    />
  );
}

interface Props {
  agent: AgentState;
  compact?: boolean;
  hideTodos?: boolean;
  hideModel?: boolean;
}

export function SessionMonitor({
  agent,
  compact = false,
  hideTodos = false,
  hideModel = false,
}: Props) {
  const shown = {
    ...agent,
    todos: hideTodos ? [] : agent.todos,
    model: hideModel ? null : agent.model,
  };
  if (!hasMonitorData(shown)) return null;
  const { outputTail, model, context, limit, lastTest, todos } = shown;
  const compaction = compactionText(agent);

  return (
    <section
      className="session-monitor"
      data-compact={compact ? 'true' : 'false'}
      aria-label="Session monitor"
      data-testid="session-monitor"
    >
      {limit && (
        <div className="sm-limit" data-status={limit.status} role="alert" data-testid="sm-limit">
          {limitText(limit, limit.ts)}
        </div>
      )}

      {(model || context || compaction || lastTest) && (
        <div className="sm-row">
          {model && (
            <span className="sm-model" title={model} data-testid="sm-model">
              {modelLabel(model)}
            </span>
          )}
          {context && (
            <span className="sm-context" title="How much of the context window is in use">
              <span
                className="sm-meter"
                role="meter"
                aria-label="Context used"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={contextPercent(context)}
              >
                <span
                  className="sm-meter-fill"
                  data-level={contextLevel(context)}
                  style={{ width: `${contextPercent(context)}%` }}
                />
              </span>
              <span data-testid="sm-context">{contextLabel(context)}</span>
            </span>
          )}
          {compaction && (
            <span className="sm-compaction" data-active={agent.compacting ? 'true' : 'false'}>
              {compaction}
            </span>
          )}
          {lastTest && (
            <span
              className="sm-test"
              data-passed={lastTest.passed ? 'true' : 'false'}
              title={lastTest.command}
              data-testid="sm-test"
            >
              {testText(lastTest)}
            </span>
          )}
        </div>
      )}

      {todos.length > 0 && (
        <details className="sm-todos" open data-testid="sm-todos">
          <summary>To-do · {todoSummary(todos)}</summary>
          <ul>
            {todos.map((todo, i) => (
              <li key={`${i}:${todo.content}`} data-status={todo.status}>
                <TodoBox status={todo.status} />
                <span>{todoText(todo)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {outputTail && (
        <details className="sm-output" open={outputTail.isError} data-testid="sm-output">
          <summary>Output{outputTail.tool ? ` · ${outputTail.tool}` : ''}</summary>
          <pre data-error={outputTail.isError ? 'true' : 'false'} tabIndex={0}>
            {outputTail.tail}
          </pre>
        </details>
      )}
    </section>
  );
}
