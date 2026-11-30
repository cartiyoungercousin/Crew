import { useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { GripVertical, Check, Pencil, Trash2, Undo2 } from 'lucide-react';
import type { AgentState } from '@shared/agent';
import { MAX_TASK_BODY, MAX_TASK_TITLE, type Task, type UpdateTaskPatch } from '@shared/tasks';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { isProMode } from '../../../shared/uiModeBoot';
import { errorMessage } from '../format';
import { ActionNote } from './ActionNote';
import { endTaskDrag, startTaskDrag } from './taskDnd';
import { GithubCardDetails, GithubOpenButton } from './GithubCardParts';
import { TaskAssignSelect } from './TaskAssignSelect';
import { editChanged, onItLabel } from './taskLogic';

type Mode = 'view' | 'edit' | 'confirmDelete';

export function TaskCard({ task, agent }: { task: Task; agent: AgentState | null }) {
  const [mode, setMode] = useState<Mode>('view');
  const [title, setTitle] = useState(task.title);
  const [body, setBody] = useState(task.body);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cardRef = useRef<HTMLLIElement>(null);

  const draggable = task.status === 'inbox' && mode === 'view' && !task.github?.closed;

  const write = async (work: () => Promise<{ ok: true } | { ok: false; error: string }>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await work();
      if (result.ok) setMode('view');
      else setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const patch = (change: UpdateTaskPatch) => write(() => window.crew.updateTask(task.id, change));
  const save = () => patch({ title: title.trim(), body: body.trim() });
  const remove = () => write(() => window.crew.deleteTask(task.id));

  const startEdit = () => {
    setTitle(task.title);
    setBody(task.body);
    setError(null);
    setMode('edit');
  };

  // Escape backs out of an edit or a delete question first; the panel stays open (it checks
  // defaultPrevented).
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && mode !== 'view') {
      e.preventDefault();
      setMode('view');
    }
  };

  const accent = { '--accent': agent?.config.color ?? 'var(--accent-fallback)' } as CSSProperties;

  return (
    <li
      ref={cardRef}
      className="ib-card"
      data-status={task.status}
      draggable={draggable}
      onDragStart={(e) => {
        if (draggable) startTaskDrag(e.nativeEvent, task.id, cardRef.current ?? undefined);
      }}
      onDragEnd={endTaskDrag}
      onKeyDown={onKeyDown}
    >
      {mode === 'edit' ? (
        <div className="ib-edit">
          <input
            type="text"
            value={title}
            maxLength={MAX_TASK_TITLE}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && editChanged(task, title, body)) void save();
            }}
            aria-label="Card title"
          />
          <textarea
            value={body}
            rows={3}
            maxLength={MAX_TASK_BODY}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Details (optional)"
            aria-label="Card details"
          />
          <div className="ib-row-actions">
            <button
              type="button"
              className="ghost compact"
              onClick={() => setMode('view')}
              disabled={busy}
            >
              Cancel
            </button>
            <button
              type="button"
              className="secondary compact"
              onClick={() => void save()}
              disabled={busy || !editChanged(task, title, body)}
            >
              Save
            </button>
          </div>
        </div>
      ) : (
        <div className="ib-card-main">
          {draggable && !isProMode() && (
            <button
              type="button"
              className="ghost icon-button compact ib-grip"
              draggable
              aria-label={`Drag ${task.title} onto a character`}
              {...tip('Drag onto a character')}
            >
              <Icon icon={GripVertical} />
            </button>
          )}
          <div className="ib-card-text">
            <span className="ib-card-title">{task.title}</span>
            {task.github ? (
              <GithubCardDetails task={task} />
            ) : (
              task.body.trim() !== '' && <span className="ib-card-body">{task.body}</span>
            )}
            {task.status === 'assigned' && (
              <span className="ib-on-it" style={accent}>
                <span className="ib-dot" aria-hidden="true" />
                {onItLabel(agent?.config.name ?? null)}
              </span>
            )}
          </div>
          {mode === 'view' && task.status !== 'assigned' && (
            <div className="ib-actions">
              <GithubOpenButton task={task} />
              {task.status === 'inbox' && (
                <>
                  {/* no 3D office to drag the card onto in Professional mode: a menu opens the same confirm */}
                  {isProMode() && <TaskAssignSelect taskId={task.id} title={task.title} />}
                  <button
                    type="button"
                    className="ghost icon-button compact"
                    onClick={startEdit}
                    aria-label={`Edit ${task.title}`}
                    {...tip('Edit')}
                  >
                    <Icon icon={Pencil} />
                  </button>
                  <button
                    type="button"
                    className="ghost icon-button compact"
                    onClick={() => void patch({ status: 'done' })}
                    disabled={busy}
                    aria-label={`Mark ${task.title} done`}
                    {...tip('Mark done')}
                  >
                    <Icon icon={Check} />
                  </button>
                </>
              )}
              {task.status === 'done' && (
                <button
                  type="button"
                  className="ghost icon-button compact"
                  onClick={() => void patch({ status: 'inbox' })}
                  disabled={busy}
                  aria-label={`Move ${task.title} back to the inbox`}
                  {...tip('Back to inbox')}
                >
                  <Icon icon={Undo2} />
                </button>
              )}
              <button
                type="button"
                className="ghost icon-button compact"
                onClick={() => {
                  setError(null);
                  setMode('confirmDelete');
                }}
                aria-label={`Delete ${task.title}`}
                {...tip('Delete')}
              >
                <Icon icon={Trash2} />
              </button>
            </div>
          )}
        </div>
      )}

      {mode === 'confirmDelete' && (
        <div className="ib-confirm" role="group" aria-label="Delete this card?">
          <span className="ib-confirm-text">Delete this card?</span>
          <button
            type="button"
            className="ghost compact"
            onClick={() => setMode('view')}
            disabled={busy}
          >
            Keep
          </button>
          <button
            type="button"
            className="danger compact"
            onClick={() => void remove()}
            disabled={busy}
          >
            Delete
          </button>
        </div>
      )}

      {error && <ActionNote text={error} />}
    </li>
  );
}
