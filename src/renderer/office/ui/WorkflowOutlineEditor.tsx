import { useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Copy,
  GripVertical,
  LayoutDashboard,
  Plus,
  Trash2,
  Redo2,
  Undo2,
} from 'lucide-react';
import {
  MAX_WORKFLOW_NAME,
  MAX_WORKFLOW_STEPS,
  flattenSteps,
  type Step,
  type StepKind,
} from '@shared/workflow';
import {
  STEP_KIND_INFO,
  createStep,
  duplicateStep,
  insertStep,
  issuesOf,
  kindInfo,
  kindUnavailable,
  moveStep,
  nudgeStep,
  outlineRows,
  removeStep,
  stepAgentIds,
  stepSummary,
  updateStep,
  worstCaseText,
  type OutlineRow,
  type StepAddress,
} from '@shared/workflowEditorModel';
import { alarmFor } from '@shared/workflowAlarm';
import { triggerSentence } from '@shared/workflowTriggerOptions';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { useRooms } from '../../shared/roomStores';
import { useOwnAgents } from '../../shared/useAgents';
import { useAutomation } from '../../shared/useWorkflows';
import { AgentSticker } from './AgentSticker';
import { ErrorNote } from './ErrorNote';
import { Presence } from './Presence';
import { Warn } from './WorkflowFields';
import { WorkflowStepForm, useWorkflowRoom } from './WorkflowStepForm';
import { shortcutLabel } from '../../shared/copy';
import { WorkflowTriggerEditor } from './WorkflowTriggerEditor';
import { KIND_FOR_KEY, ADD_KEY, KIND_ICON } from './workflowKinds';
import {
  applyEdit,
  clearNotices,
  closeSession,
  saveSession,
  select,
  sessionDirty,
  historyKey,
  redoEdit,
  undoEdit,
  updateDraft,
  useSession,
} from './workflowSession';

interface Props {
  onBack: () => void;
  onSaved: () => void;
  // Flip to the whiteboard board (same draft).
  onOpenBoard: () => void;
}

type Drop = { key: string; where: 'before' | 'after' | 'into' } | null;

export function WorkflowOutlineEditor({ onBack, onSaved, onOpenBoard }: Props) {
  const session = useSession();
  const { draft, selectedId, saving, error, notes } = session;
  const agents = useOwnAgents();
  const automation = useAutomation();
  const room = useWorkflowRoom(draft, agents);
  const [addOpen, setAddOpen] = useState<string | null>(null);
  const [triggerOpen, setTriggerOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop>(null);
  const rowRefs = useRef(new Map<string, HTMLElement>());

  const agentIds = useMemo(() => agents.map((a) => a.config.id), [agents]);
  const rooms = useRooms();
  const issues = useMemo(
    () =>
      issuesOf(draft, {
        agentIds,
        workspaceOf: (id) => agents.find((a) => a.config.id === id)?.config.workspacePath,
        allowedChecks: room.allowed,
        rooms: rooms.map((r) => ({ id: r.id, name: r.name })),
        roomOf: (id) => agents.find((a) => a.config.id === id)?.config.roomId,
      }),
    [draft, agentIds, agents, room.allowed, rooms],
  );
  const rows = useMemo(() => outlineRows(draft.steps), [draft.steps]);
  const nameOf = (id: string) => agents.find((a) => a.config.id === id)?.config.name ?? null;
  const dirty = sessionDirty(session);
  const armed =
    session.workflowId !== null ? alarmFor(session.workflowId, automation).state !== 'none' : false;
  const total = flattenSteps(draft.steps).length;

  const focusRow = (key: string | undefined, immediate = false) => {
    if (!key) return;
    const el = rowRefs.current.get(key);
    if (immediate && el) {
      el.focus();
      return;
    }
    window.setTimeout(() => rowRefs.current.get(key)?.focus(), 40);
  };

  const add = (kind: StepKind, at: StepAddress) => {
    if (kindUnavailable(kind)) return;
    const first = agents[0]?.config.id ?? '';
    const step = createStep(draft.steps, kind, kind === 'agent' || kind === 'fanout' ? first : '');
    if (applyEdit(insertStep(draft.steps, at, step))) {
      setAddOpen(null);
      focusRow(`step:${step.id}`);
    }
  };

  const update = (id: string, change: (s: Step) => Step) =>
    updateDraft((d) => ({ ...d, steps: updateStep(d.steps, id, change) }));

  const save = async () => {
    const first = issues.all.find((i) => i.severity === 'error' && i.stepId !== undefined);
    if (issues.errors > 0 && first?.stepId) select(first.stepId);
    const saved = await saveSession(issues.errors > 0);
    if (saved) onSaved();
  };

  const leave = () => {
    if (dirty && !confirmLeave) {
      setConfirmLeave(true);
      return;
    }
    closeSession();
    onBack();
  };

  const move = (key: string, delta: -1 | 1) => {
    const index = rows.findIndex((r) => r.key === key);
    const next = rows[index + delta]?.key;
    focusRow(next, true);
  };

  const onRowKey = (event: KeyboardEvent<HTMLElement>, row: OutlineRow) => {
    if (event.target !== event.currentTarget) return;
    const meta = event.ctrlKey || event.metaKey;
    const history = historyKey(event);
    if (history) {
      event.preventDefault();
      if (history === 'undo') undoEdit();
      else redoEdit();
      return;
    }
    if (row.kind === 'add') {
      const kind = KIND_FOR_KEY[event.key.toLowerCase()];
      if (kind && !meta && !event.altKey) {
        event.preventDefault();
        add(kind, row.address);
        return;
      }
    }
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        if (event.altKey && row.kind === 'step') {
          if (applyEdit(nudgeStep(draft.steps, row.stepId, 1), { select: false }))
            focusRow(row.key);
        } else move(row.key, 1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        if (event.altKey && row.kind === 'step') {
          if (applyEdit(nudgeStep(draft.steps, row.stepId, -1), { select: false }))
            focusRow(row.key);
        } else move(row.key, -1);
        break;
      case 'ArrowRight':
        if (row.kind === 'step') {
          event.preventDefault();
          select(row.stepId);
        }
        break;
      case 'ArrowLeft':
        if (row.kind === 'step' && selectedId === row.stepId) {
          event.preventDefault();
          select(null);
        }
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (row.kind === 'step') select(selectedId === row.stepId ? null : row.stepId);
        else if (row.kind === 'add') setAddOpen(addOpen === row.key ? null : row.key);
        break;
      case 'Escape':
        if (addOpen !== null) {
          event.stopPropagation();
          setAddOpen(null);
        } else if (selectedId !== null) {
          event.stopPropagation();
          select(null);
        }
        break;
      case 'Delete':
      case 'Backspace':
        if (row.kind === 'step') {
          event.preventDefault();
          const next = rows[rows.findIndex((r) => r.key === row.key) + 1]?.key ?? rows[0]?.key;
          if (applyEdit(removeStep(draft.steps, row.stepId), { select: false })) {
            if (selectedId === row.stepId) select(null);
            focusRow(next);
          }
        }
        break;
      case 'd':
      case 'D':
        if (meta && row.kind === 'step') {
          event.preventDefault();
          applyEdit(duplicateStep(draft.steps, row.stepId));
        }
        break;
      default:
    }
  };

  const dropAddress = (row: OutlineRow, where: 'before' | 'after' | 'into'): StepAddress | null => {
    if (row.kind === 'step') {
      return { ...row.address, index: row.address.index + (where === 'after' ? 1 : 0) };
    }
    if (row.kind === 'add') return row.address;
    if (row.kind === 'branch') return { parentId: row.parentId, branch: row.branch, index: 0 };
    return null;
  };
  const whereOver = (
    event: DragEvent<HTMLElement>,
    row: OutlineRow,
  ): 'before' | 'after' | 'into' => {
    if (row.kind !== 'step') return 'into';
    const box = event.currentTarget.getBoundingClientRect();
    return event.clientY < box.top + box.height / 2 ? 'before' : 'after';
  };
  const onDragOver = (event: DragEvent<HTMLElement>, row: OutlineRow) => {
    if (dragId === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const where = whereOver(event, row);
    setDrop((d) => (d?.key === row.key && d.where === where ? d : { key: row.key, where }));
  };
  const onDrop = (event: DragEvent<HTMLElement>, row: OutlineRow) => {
    event.preventDefault();
    // decided from where the pointer is NOW, not from the line last drawn
    const target = whereOver(event, row);
    const address = dropAddress(row, target);
    const moving = dragId;
    setDragId(null);
    setDrop(null);
    // the dropped row keeps the selection it had: it must not spring open into its form and push
    // the list away
    if (
      moving !== null &&
      address &&
      applyEdit(moveStep(draft.steps, moving, address), { select: false })
    )
      focusRow(`step:${moving}`);
  };

  const renderRow = (row: OutlineRow) => {
    const indent = { paddingInlineStart: `calc(var(--sp-4) * ${row.depth})` };
    if (row.kind === 'branch') {
      return (
        <li
          key={row.key}
          className="wfe-branch"
          style={indent}
          role="treeitem"
          aria-level={row.depth + 1}
          tabIndex={-1}
          ref={(el) => {
            if (el) rowRefs.current.set(row.key, el);
            else rowRefs.current.delete(row.key);
          }}
          onKeyDown={(e) => onRowKey(e, row)}
          onDragOver={(e) => onDragOver(e, row)}
          onDrop={(e) => onDrop(e, row)}
          data-drop={drop?.key === row.key || undefined}
        >
          <span>{row.label}</span>
        </li>
      );
    }
    if (row.kind === 'add') {
      const open = addOpen === row.key;
      return (
        <li
          key={row.key}
          className="wfe-add-row"
          style={indent}
          role="treeitem"
          aria-level={row.depth + 1}
          onDragOver={(e) => onDragOver(e, row)}
          onDrop={(e) => onDrop(e, row)}
          data-drop={drop?.key === row.key || undefined}
        >
          <button
            type="button"
            className="ghost compact wfe-add"
            ref={(el) => {
              if (el) rowRefs.current.set(row.key, el);
              else rowRefs.current.delete(row.key);
            }}
            onKeyDown={(e) => onRowKey(e, row)}
            aria-expanded={open}
            disabled={total >= MAX_WORKFLOW_STEPS}
            onClick={() => setAddOpen(open ? null : row.key)}
            {...tip(
              total >= MAX_WORKFLOW_STEPS
                ? `At most ${MAX_WORKFLOW_STEPS} steps.`
                : 'Add a step. Press a letter to pick a kind.',
            )}
          >
            <Icon icon={Plus} /> Add a step
          </button>
          <Presence show={open}>
            {open && (
              <div className="wfe-kinds" role="menu" aria-label="Step kinds">
                {STEP_KIND_INFO.map((info) => {
                  const off = kindUnavailable(info.kind);
                  return (
                    <button
                      key={info.kind}
                      type="button"
                      role="menuitem"
                      className="secondary compact wfe-kind"
                      disabled={off !== null}
                      onClick={() => add(info.kind, row.address)}
                      {...tip(off ?? info.hint)}
                    >
                      <Icon icon={KIND_ICON[info.kind]} />
                      {info.label}
                      <kbd>{ADD_KEY[info.kind]}</kbd>
                    </button>
                  );
                })}
              </div>
            )}
          </Presence>
        </li>
      );
    }
    const step = row.step;
    const selected = selectedId === step.id;
    const rowIssues = issues.byStep.get(step.id) ?? [];
    const errors = rowIssues.filter((i) => i.severity === 'error').length;
    const kind = kindInfo(step.kind);
    const stickers = stepAgentIds(step).slice(0, 3);
    return (
      <li key={row.key} className="wfe-step-item" role="none">
        <div
          className="wfe-step"
          style={indent}
          role="treeitem"
          aria-level={row.depth + 1}
          aria-expanded={selected}
          aria-selected={selected}
          tabIndex={0}
          draggable
          ref={(el) => {
            if (el) rowRefs.current.set(row.key, el);
            else rowRefs.current.delete(row.key);
          }}
          data-selected={selected || undefined}
          data-kind={step.kind}
          data-invalid={errors > 0 || undefined}
          data-dragging={dragId === step.id || undefined}
          data-drop={drop?.key === row.key ? drop.where : undefined}
          onKeyDown={(e) => onRowKey(e, row)}
          onClick={() => select(selected ? null : step.id)}
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', step.id);
            setDragId(step.id);
            // after the browser has taken the drag image: changing the list inside dragstart can
            // cancel the drag
            window.setTimeout(clearNotices, 0);
          }}
          onDragEnd={() => {
            setDragId(null);
            setDrop(null);
          }}
          onDragOver={(e) => onDragOver(e, row)}
          onDrop={(e) => onDrop(e, row)}
        >
          <Icon icon={GripVertical} className="wfe-grip" />
          <span className="wf-step-num">{row.position + 1}</span>
          <Icon icon={KIND_ICON[step.kind]} />
          <span className="wfe-step-main">
            <strong>{kind.label}</strong>
            <span className="wfe-step-summary">{stepSummary(step, { agentName: nameOf })}</span>
          </span>
          {stickers.map((id) => (
            <AgentSticker key={id} agentId={id} size={22} />
          ))}
          {rowIssues.length > 0 && (
            <span
              className="wfe-issue"
              data-severity={errors > 0 ? 'error' : 'warning'}
              {...tip(rowIssues.map((i) => i.message).join(' '))}
            >
              {rowIssues.length}
            </span>
          )}
          <span className="wfe-step-tools">
            <button
              type="button"
              className="ghost compact icon-button"
              aria-label={`Move step ${row.position + 1} up`}
              onClick={(e) => {
                e.stopPropagation();
                applyEdit(nudgeStep(draft.steps, step.id, -1), { select: false });
              }}
              {...tip('Move up', { kbd: 'Alt+Up' })}
            >
              <Icon icon={ArrowUp} />
            </button>
            <button
              type="button"
              className="ghost compact icon-button"
              aria-label={`Move step ${row.position + 1} down`}
              onClick={(e) => {
                e.stopPropagation();
                applyEdit(nudgeStep(draft.steps, step.id, 1), { select: false });
              }}
              {...tip('Move down', { kbd: 'Alt+Down' })}
            >
              <Icon icon={ArrowDown} />
            </button>
            <button
              type="button"
              className="ghost compact icon-button"
              aria-label={`Copy step ${row.position + 1}`}
              disabled={step.kind === 'fanout'}
              onClick={(e) => {
                e.stopPropagation();
                applyEdit(duplicateStep(draft.steps, step.id));
              }}
              {...tip('Make a copy', { kbd: shortcutLabel('CommandOrControl+D') })}
            >
              <Icon icon={Copy} />
            </button>
            <button
              type="button"
              className="ghost compact icon-button remove-link"
              aria-label={`Remove step ${row.position + 1}`}
              onClick={(e) => {
                e.stopPropagation();
                if (applyEdit(removeStep(draft.steps, step.id), { select: false }) && selected) {
                  select(null);
                }
              }}
              {...tip('Remove this step', { kbd: 'Delete' })}
            >
              <Icon icon={Trash2} />
            </button>
          </span>
          <Icon icon={ChevronRight} className="wfe-chevron" />
        </div>
        <Presence show={selected}>
          {selected && (
            <div className="wfe-form-wrap" style={indent}>
              <WorkflowStepForm
                step={step}
                draft={draft}
                agents={agents}
                issues={rowIssues}
                update={update}
                select={select}
              />
            </div>
          )}
        </Presence>
      </li>
    );
  };

  return (
    <div className="wf-editor wfe" data-testid="outline-editor">
      <div className="wfe-top">
        <label className="wf-field wfe-field wfe-title">
          <span className="wfe-label">Workflow name</span>
          <input
            type="text"
            value={draft.name}
            maxLength={MAX_WORKFLOW_NAME}
            onChange={(e) => updateDraft((d) => ({ ...d, name: e.target.value }))}
            aria-label="Workflow name"
          />
        </label>
        <button
          type="button"
          className="secondary compact wfe-toggle"
          onClick={onOpenBoard}
          {...tip('Edit the same workflow on the whiteboard')}
        >
          <Icon icon={LayoutDashboard} /> Whiteboard
        </button>
      </div>

      <div className="wfe-trigger-row">
        <span className="wfe-label">Starts</span>
        <button
          type="button"
          className="ghost compact wfe-trigger-button"
          aria-expanded={triggerOpen}
          onClick={() => setTriggerOpen((o) => !o)}
        >
          {triggerSentence(draft.trigger)}
          <Icon icon={ChevronRight} className="wfe-chevron" />
        </button>
      </div>
      <Presence show={triggerOpen}>
        {triggerOpen && (
          <div className="wfe-trigger-wrap">
            <WorkflowTriggerEditor
              trigger={draft.trigger}
              room={room.workspace}
              onChange={(trigger) => updateDraft((d) => ({ ...d, trigger }))}
            />
          </div>
        )}
      </Presence>

      <div className="wfe-summary" role="status">
        <span className="wfe-worst" data-testid="worst-case">
          {worstCaseText(issues.worstCase)}
        </span>
        <span className="muted small">{total === 1 ? '1 step' : `${total} steps`}</span>
        {issues.errors > 0 && (
          <span className="wfe-count" data-severity="error">
            {issues.errors === 1 ? '1 problem' : `${issues.errors} problems`}
          </span>
        )}
        <button
          type="button"
          className="ghost compact"
          disabled={session.history.length === 0}
          onClick={() => undoEdit()}
          {...tip('Undo the last change to the steps', {
            kbd: shortcutLabel('CommandOrControl+Z'),
          })}
        >
          <Icon icon={Undo2} /> Undo
        </button>
        <button
          type="button"
          className="ghost compact"
          disabled={session.future.length === 0}
          onClick={() => redoEdit()}
          {...tip('Redo the change you just undid', { kbd: shortcutLabel('CommandOrControl+Y') })}
        >
          <Icon icon={Redo2} /> Redo
        </button>
      </div>

      {issues.general.map((issue) =>
        issue.severity === 'error' ? (
          <ErrorNote key={issue.kind + issue.message} error={issue.message} />
        ) : (
          <Warn key={issue.kind + issue.message}>{issue.message}</Warn>
        ),
      )}

      {(error || notes.length > 0) && (
        <div className="wfe-notice" role="status" data-testid="outline-notice">
          {error && <ErrorNote error={error} />}
          {notes.map((note) => (
            <p key={note} className="wfe-hint">
              {note}
            </p>
          ))}
        </div>
      )}

      <ul
        className="wfe-outline"
        role="tree"
        aria-label="Steps"
        onDragLeave={(e) => {
          // dragleave also fires when the pointer crosses from one row into its child: only a real
          // exit clears the line
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop(null);
        }}
      >
        {rows.map(renderRow)}
      </ul>

      {armed && dirty && (
        <Warn>
          This workflow is armed. Saving a change disarms it; you arm it again from the list.
        </Warn>
      )}

      {confirmLeave && (
        <div className="confirm-box" role="alertdialog" aria-label="Discard changes">
          <strong>Discard your changes?</strong>
          <p>Nothing was saved yet.</p>
          <div className="confirm-actions">
            <button
              type="button"
              className="danger compact"
              onClick={() => {
                closeSession();
                onBack();
              }}
            >
              Discard
            </button>
            <button
              type="button"
              className="secondary compact"
              onClick={() => setConfirmLeave(false)}
            >
              Keep editing
            </button>
          </div>
        </div>
      )}

      <div className="wf-actions wfe-actions">
        <button type="button" className="secondary" onClick={leave} disabled={saving}>
          Back
        </button>
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving || (!dirty && session.workflowId !== null)}
        >
          {saving ? 'Saving…' : 'Save workflow'}
        </button>
      </div>
    </div>
  );
}
