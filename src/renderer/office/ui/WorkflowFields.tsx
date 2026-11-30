import { useRef, useState, type ReactNode } from 'react';
import { Plus, Trash2, TriangleAlert } from 'lucide-react';
import type { AgentState } from '@shared/agent';
import { MAX_FANOUT, MAX_TEMPLATE_LENGTH, MIN_FANOUT, type AgentRef } from '@shared/workflow';
import {
  CONDITION_FACTS,
  CONDITION_FACT_NAMES,
  GATE_DECISIONS,
  type Condition,
  type ConditionFact,
} from '@shared/workflowFacts';
import {
  DECISION_LABEL,
  OP_LABEL,
  defaultConditionFor,
  opsFor,
  withFact,
  type ChipGroup,
} from '@shared/workflowEditorModel';
import {
  MAX_CHECK_COMMANDS_PER_ROOM,
  checkCommandProblem,
  storedCheckCommands,
  withCheckCommands,
  type CheckCommandMap,
} from '@shared/workflowCheck';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { useSettings } from '../../shared/useSettings';
import { settingsStore } from '../../shared/settingsStore';
import { Select } from './Select';

/** A label over a control (the editors' one field shape) */
export function Field({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={`wf-field wfe-field${className ? ` ${className}` : ''}`}>
      <span className="wfe-label">{label}</span>
      {children}
      {hint && <span className="wfe-hint">{hint}</span>}
    </label>
  );
}

export function Warn({ children }: { children: ReactNode }) {
  return (
    <div className="wf-warning wfe-note">
      <Icon icon={TriangleAlert} />
      <span>{children}</span>
    </div>
  );
}

export function TemplateField({
  label,
  value,
  onChange,
  chips,
  placeholder,
  rows = 4,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  chips: ChipGroup[];
  placeholder?: string;
  rows?: number;
  hint?: ReactNode;
}) {
  const area = useRef<HTMLTextAreaElement>(null);
  const insert = (name: string) => {
    const el = area.current;
    const text = `{${name}}`;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    onChange(value.slice(0, start) + text + value.slice(end));
    window.requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + text.length, start + text.length);
    });
  };
  return (
    <div className="wf-field wfe-field">
      <label className="wfe-label" htmlFor={`${label}-${rows}`}>
        {label}
      </label>
      <textarea
        id={`${label}-${rows}`}
        ref={area}
        value={value}
        rows={rows}
        maxLength={MAX_TEMPLATE_LENGTH + 100}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
      {chips.length > 0 && (
        <div className="wfe-chips" role="group" aria-label="Insert a variable">
          {chips.map((group) => (
            <div
              key={group.title}
              className="wfe-chip-group"
              data-untrusted={group.untrusted || undefined}
            >
              <span className="wfe-chip-title">
                {group.title}
                {group.untrusted ? ', outside text' : ''}
              </span>
              {group.items.map((name) => (
                <button
                  key={name}
                  type="button"
                  className="wf-chip"
                  onClick={() => insert(name)}
                  {...tip(`Insert {${name}}`)}
                >
                  {`{${name}}`}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
      {hint && <span className="wfe-hint">{hint}</span>}
    </div>
  );
}

export const agentLabel = (a: AgentState): string => `${a.config.name} (${a.config.role})`;

export function AgentRefField({
  label,
  value,
  agents,
  onChange,
  allowRotation = true,
  exclude = [],
}: {
  label: string;
  value: AgentRef;
  agents: readonly AgentState[];
  onChange: (next: AgentRef) => void;
  allowRotation?: boolean;
  exclude?: readonly string[];
}) {
  const mode = value.mode === 'rotation' ? 'rotation' : 'fixed';
  const known = (id: string) => agents.some((a) => a.config.id === id);
  return (
    <div className="wfe-agentref">
      {value.mode === 'role' && (
        <Warn>This card is for the "{value.role}" role. Pick an agent to fill it.</Warn>
      )}
      {allowRotation && (
        <Field label="Who">
          <Select
            value={mode}
            onChange={(e) =>
              onChange(
                e.target.value === 'rotation'
                  ? {
                      mode: 'rotation',
                      agentIds:
                        value.mode === 'fixed' && value.agentId !== '' ? [value.agentId] : [],
                    }
                  : {
                      mode: 'fixed',
                      agentId: value.mode === 'rotation' ? (value.agentIds[0] ?? '') : '',
                    },
              )
            }
            aria-label={`${label}: one agent or take turns`}
          >
            <option value="fixed">One agent</option>
            <option value="rotation">Take turns</option>
          </Select>
        </Field>
      )}
      {mode === 'fixed' ? (
        <Field label={label}>
          <Select
            value={value.mode === 'fixed' ? value.agentId : ''}
            onChange={(e) => onChange({ mode: 'fixed', agentId: e.target.value })}
            aria-label={label}
          >
            <option value="">Choose an agent…</option>
            {value.mode === 'fixed' && value.agentId !== '' && !known(value.agentId) && (
              <option value={value.agentId}>(removed agent)</option>
            )}
            {agents.map((a) => (
              <option
                key={a.config.id}
                value={a.config.id}
                disabled={
                  exclude.includes(a.config.id) &&
                  !(value.mode === 'fixed' && value.agentId === a.config.id)
                }
              >
                {agentLabel(a)}
              </option>
            ))}
          </Select>
        </Field>
      ) : (
        <fieldset className="wfe-rotation">
          <legend className="wfe-label">Take turns, in this order</legend>
          {agents.map((a) => {
            const ids = value.mode === 'rotation' ? value.agentIds : [];
            const at = ids.indexOf(a.config.id);
            return (
              <label key={a.config.id} className="wf-check">
                <input
                  type="checkbox"
                  checked={at >= 0}
                  onChange={(e) =>
                    onChange({
                      mode: 'rotation',
                      agentIds: e.target.checked
                        ? [...ids, a.config.id]
                        : ids.filter((id) => id !== a.config.id),
                    })
                  }
                />
                <span className="dot" style={{ background: a.config.color }} aria-hidden="true" />
                {agentLabel(a)}
                {at >= 0 && <span className="wfe-order">{at + 1}</span>}
              </label>
            );
          })}
        </fieldset>
      )}
    </div>
  );
}

// Fan-out lanes: 2 to 4 different agents, each in its own worktree.
export function LanesField({
  lanes,
  agents,
  onChange,
}: {
  lanes: AgentRef[];
  agents: readonly AgentState[];
  onChange: (next: AgentRef[]) => void;
}) {
  const used = lanes.flatMap((l) => (l.mode === 'fixed' && l.agentId !== '' ? [l.agentId] : []));
  return (
    <div className="wfe-lanes">
      <span className="wfe-label">Agents, one per lane</span>
      {lanes.map((lane, i) => (
        <div key={i} className="wfe-lane">
          <span className="wf-step-num">{i + 1}</span>
          <Select
            value={lane.mode === 'fixed' ? lane.agentId : ''}
            onChange={(e) =>
              onChange(
                lanes.map((l, j) => (j === i ? { mode: 'fixed', agentId: e.target.value } : l)),
              )
            }
            aria-label={`Lane ${i + 1} agent`}
          >
            <option value="">Choose an agent…</option>
            {lane.mode === 'fixed' &&
              lane.agentId !== '' &&
              !agents.some((a) => a.config.id === lane.agentId) && (
                <option value={lane.agentId}>(removed agent)</option>
              )}
            {agents.map((a) => (
              <option
                key={a.config.id}
                value={a.config.id}
                disabled={
                  used.includes(a.config.id) &&
                  !(lane.mode === 'fixed' && lane.agentId === a.config.id)
                }
              >
                {agentLabel(a)}
              </option>
            ))}
          </Select>
          <button
            type="button"
            className="ghost compact icon-button remove-link"
            disabled={lanes.length <= MIN_FANOUT}
            onClick={() => onChange(lanes.filter((_, j) => j !== i))}
            aria-label={`Remove lane ${i + 1}`}
            {...tip(
              lanes.length <= MIN_FANOUT ? 'A fan-out needs at least 2 lanes.' : 'Remove this lane',
            )}
          >
            <Icon icon={Trash2} />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="secondary compact wfe-add-lane"
        disabled={lanes.length >= MAX_FANOUT}
        onClick={() => onChange([...lanes, { mode: 'fixed', agentId: '' }])}
      >
        <Icon icon={Plus} /> Add a lane
      </button>
    </div>
  );
}

const FACT_ORDER: ConditionFact[] = [...CONDITION_FACT_NAMES];

export function ConditionFields({
  condition,
  sources,
  onChange,
  invalid,
}: {
  condition: Condition;
  sources: (fact: ConditionFact) => string[];
  onChange: (next: Condition) => void;
  invalid?: string | null;
}) {
  const spec = CONDITION_FACTS[condition.fact];
  const of = sources(condition.fact);
  const setValue = (value: Condition['value']) => onChange({ ...condition, value });
  return (
    <div className="wfe-condition">
      <Field label="Look at">
        <Select
          value={condition.fact}
          onChange={(e) => onChange(withFact(condition, e.target.value as ConditionFact))}
          aria-label="Fact"
        >
          {FACT_ORDER.map((fact) => (
            <option key={fact} value={fact}>
              {CONDITION_FACTS[fact].label}
            </option>
          ))}
        </Select>
      </Field>
      {of.length > 0 && (
        <Field label="From">
          <Select
            value={condition.of ?? ''}
            onChange={(e) => {
              const next = { ...condition };
              if (e.target.value === '') delete next.of;
              else next.of = e.target.value;
              onChange(next);
            }}
            aria-label="From which step"
          >
            <option value="">
              The latest {spec.source === 'agent' ? 'agent step' : spec.source} step
            </option>
            {of.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <div className="wfe-row">
        <Field label="Is">
          <Select
            value={condition.op}
            onChange={(e) => onChange({ ...condition, op: e.target.value as Condition['op'] })}
            aria-label="Comparison"
          >
            {opsFor(condition.fact).map((op) => (
              <option key={op} value={op}>
                {OP_LABEL[op]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Value">
          {spec.kind === 'bool' ? (
            <Select
              value={condition.value === true || condition.value === 'true' ? 'yes' : 'no'}
              onChange={(e) => setValue(e.target.value === 'yes')}
              aria-label="Value"
            >
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </Select>
          ) : spec.kind === 'number' ? (
            <input
              type="number"
              value={typeof condition.value === 'number' ? condition.value : 0}
              onChange={(e) => setValue(Number(e.target.value) || 0)}
              aria-label="Value"
            />
          ) : spec.kind === 'decision' ? (
            <Select
              value={String(condition.value)}
              onChange={(e) => setValue(e.target.value)}
              aria-label="Value"
            >
              {GATE_DECISIONS.map((d) => (
                <option key={d} value={d}>
                  {DECISION_LABEL[d] ?? d}
                </option>
              ))}
            </Select>
          ) : (
            <input
              type="text"
              value={String(condition.value)}
              onChange={(e) => setValue(e.target.value)}
              placeholder="src/**"
              spellCheck={false}
              aria-label="File pattern"
            />
          )}
        </Field>
      </div>
      {invalid && <span className="wfe-error">{invalid}</span>}
      <span className="wfe-hint">
        Conditions read facts: a test result, a file, a number, your decision. Never what an agent
        said.
      </span>
    </div>
  );
}

export { defaultConditionFor };

export function CheckAllowList({
  workspace,
  roomName,
  testCommand,
}: {
  workspace: string;
  roomName: string;
  testCommand: string;
}) {
  const settings = useSettings();
  const map: CheckCommandMap = settings['workflows.checkCommands'];
  const stored = storedCheckCommands(map, workspace);
  const same = (a: string, b: string) =>
    a.trim().replace(/\s+/g, ' ') === b.trim().replace(/\s+/g, ' ');
  // The room's test command is always allowed already: it is not listed twice
  const own = stored.filter((c) => testCommand === '' || !same(c, testCommand));
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const write = (list: string[]) => {
    void settingsStore.set('workflows.checkCommands', withCheckCommands(map, workspace, list));
  };
  const add = () => {
    const problem = same(text, testCommand)
      ? "That is already the room's test command."
      : checkCommandProblem(stored, text);
    if (problem) {
      setError(problem);
      return;
    }
    write([...stored, text.trim().replace(/\s+/g, ' ')]);
    setText('');
    setError(null);
  };
  return (
    <details className="wfe-allow">
      <summary>Allowed commands in {roomName || 'this room'}</summary>
      <ul className="wfe-allow-list">
        <li>
          {testCommand !== '' ? (
            <code>{testCommand}</code>
          ) : (
            <span className="muted">No test command set</span>
          )}
          <span className="muted small">the room's test command</span>
        </li>
        {own.map((command) => (
          <li key={command}>
            <code>{command}</code>
            <button
              type="button"
              className="ghost compact icon-button remove-link"
              aria-label={`Stop allowing ${command}`}
              onClick={() => write(stored.filter((c) => c !== command))}
              {...tip('Stop allowing this')}
            >
              <Icon icon={Trash2} />
            </button>
          </li>
        ))}
      </ul>
      <div className="wfe-allow-add">
        <input
          type="text"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
          placeholder="node --version"
          spellCheck={false}
          disabled={own.length >= MAX_CHECK_COMMANDS_PER_ROOM}
          aria-label="A command to allow"
        />
        <button
          type="button"
          className="secondary compact"
          disabled={text.trim() === ''}
          onClick={add}
        >
          Allow
        </button>
      </div>
      {error && <span className="wfe-error">{error}</span>}
      <span className="wfe-hint">
        Plain words only: no pipes, quotes or &amp;&amp;. Crew runs the command itself with no
        shell, and the guard rules still apply.
      </span>
    </details>
  );
}
