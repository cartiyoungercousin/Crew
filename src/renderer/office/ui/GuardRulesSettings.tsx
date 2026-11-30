import { useEffect, useId, useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import type {
  GuardBlock,
  GuardRule,
  GuardRuleAction,
  GuardRuleInput,
  GuardRuleKind,
  TurnBudgetPeriod,
} from '@shared/guard';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { agentStore } from '../../shared/agentStore';
import { useAgents } from '../../shared/useAgents';
import { useRooms } from '../../shared/roomStores';
import { useGuardRules } from '../../shared/utilityStores';
import { ErrorNote } from './ErrorNote';
import { errorMessage } from './format';
import { Select } from './Select';
import {
  ACTION_LABEL,
  GUARD_KINDS,
  GUARD_PROMISE,
  GUARD_PROMISE_LONG,
  KIND_EXAMPLE,
  KIND_NOUN,
  KIND_PLACEHOLDER,
  actionFor,
  agoText,
  budgetPattern,
  budgetSentence,
  builtinInput,
  checkDraft,
  draftFromRule,
  emptyDraft,
  groupRules,
  ruleNote,
  scopeChoices,
  scopeLabel,
  shortReason,
  shortTarget,
  splitBudget,
  type RuleDraft,
} from './guardText';

const RECENT_LIMIT = 20;
const CLOCK_MS = 30_000;

export function GuardRulesSettings() {
  const rules = useGuardRules();
  const groups = useMemo(() => groupRules(rules), [rules]);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const run = async (action: () => Promise<{ ok: boolean; error?: string }>): Promise<boolean> => {
    setError(null);
    try {
      const result = await action();
      if (!result.ok) setError(result.error ?? 'That did not work.');
      return result.ok;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    }
  };

  const save = (input: GuardRuleInput) => run(() => window.crew.saveGuardRule(input));
  const toggle = (rule: GuardRule, enabled: boolean) =>
    run(() => window.crew.toggleGuardRule(rule.id, enabled));
  const remove = async (rule: GuardRule) => {
    setConfirmDelete(null);
    await run(() => window.crew.deleteGuardRule(rule.id));
  };

  const changeAction = (rule: GuardRule, action: GuardRuleAction) => {
    if (rule.builtin) {
      void save(builtinInput(rule, { action }));
      return;
    }
    const check = checkDraft({ ...draftFromRule(rule), action });
    if (check.ok) void save(check.input);
    else setError(check.error);
  };

  return (
    <section className="setting-block guard-rules" data-testid="guard-rules-section">
      <h3 className="setting-title">Guard rules</h3>
      <p className="setting-help" {...tip(GUARD_PROMISE_LONG, { side: 'left' })}>
        {GUARD_PROMISE}
      </p>

      {groups.map((group) => (
        <div key={group.kind} className="guard-group">
          <h4 className="guard-group-title">{group.label}</h4>
          <ul className="guard-list">
            {group.rules.map((rule) => (
              <li key={rule.id} className="guard-item" data-enabled={rule.enabled}>
                <GuardRow
                  rule={rule}
                  onToggle={(on) => void toggle(rule, on)}
                  onAction={(action) => changeAction(rule, action)}
                  onEdit={() => {
                    setEditing(editing === rule.id ? null : rule.id);
                    setConfirmDelete(null);
                    setAdding(false);
                  }}
                  onDelete={() => {
                    setConfirmDelete(rule.id);
                    setEditing(null);
                  }}
                />
                {editing === rule.id && (
                  <RuleForm
                    key={rule.id}
                    initial={draftFromRule(rule)}
                    builtin={rule.builtin}
                    submitLabel="Save"
                    onCancel={() => setEditing(null)}
                    onSave={async (input) => {
                      const ok = await save(input);
                      if (ok) setEditing(null);
                      return ok;
                    }}
                  />
                )}
                {confirmDelete === rule.id && (
                  <div
                    className="confirm-box"
                    role="alertdialog"
                    aria-label="Delete rule"
                    onKeyDown={(e) => {
                      if (e.key !== 'Escape') return;
                      e.stopPropagation();
                      setConfirmDelete(null);
                    }}
                  >
                    <strong>Delete this rule?</strong>
                    <code className="guard-pattern">{rule.pattern}</code>
                    <div className="confirm-actions">
                      <button
                        type="button"
                        className="danger compact"
                        onClick={() => void remove(rule)}
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        className="secondary compact"
                        autoFocus
                        onClick={() => setConfirmDelete(null)}
                      >
                        Keep
                      </button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}

      {adding ? (
        <RuleForm
          initial={emptyDraft()}
          builtin={false}
          submitLabel="Add rule"
          onCancel={() => setAdding(false)}
          onSave={async (input) => {
            const ok = await save(input);
            if (ok) setAdding(false);
            return ok;
          }}
        />
      ) : (
        <div className="setting-actions">
          <button
            type="button"
            className="secondary compact"
            onClick={() => {
              setAdding(true);
              setEditing(null);
              setConfirmDelete(null);
            }}
          >
            <Icon icon={Plus} />
            Add a rule
          </button>
        </div>
      )}

      {error && <ErrorNote error={error} />}

      <RecentBlocks />
    </section>
  );
}

interface RowProps {
  rule: GuardRule;
  onToggle: (enabled: boolean) => void;
  onAction: (action: GuardRuleAction) => void;
  onEdit: () => void;
  onDelete: () => void;
}

function GuardRow({ rule, onToggle, onAction, onEdit, onDelete }: RowProps) {
  const rooms = useRooms();
  const note = ruleNote(rule);
  const isBudget = rule.kind === 'turn_budget';
  const meta: string[] = [];
  if (rule.builtin) meta.push('Built in');
  if (rule.scope !== 'global') meta.push(scopeLabel(rule.scope, rooms));
  if (isBudget) {
    const sentence = budgetSentence(rule.pattern);
    if (sentence) meta.push(sentence);
  }
  return (
    <div className="guard-row">
      <input
        type="checkbox"
        className="switch"
        role="switch"
        checked={rule.enabled}
        aria-label={`${rule.pattern}: ${rule.enabled ? 'on' : 'off'}`}
        onChange={(e) => onToggle(e.target.checked)}
      />
      <div className="guard-main">
        <code className="guard-pattern" {...tip(rule.pattern)}>
          {rule.pattern}
        </code>
        {meta.length > 0 && <span className="guard-meta faint small">{meta.join(' · ')}</span>}
        {note !== '' && (
          <span className="guard-note muted small" {...tip(note)}>
            {note}
          </span>
        )}
      </div>
      <Select
        className="guard-action"
        value={actionFor(rule.kind, rule.action)}
        disabled={isBudget}
        aria-label={`Action for ${rule.pattern}`}
        onChange={(e) => onAction(e.target.value as GuardRuleAction)}
      >
        <option value="block">{ACTION_LABEL.block}</option>
        <option value="ask">{ACTION_LABEL.ask}</option>
      </Select>
      <button
        type="button"
        className="ghost icon-button compact"
        aria-label={`Edit ${rule.pattern}`}
        {...tip('Edit')}
        onClick={onEdit}
      >
        <Icon icon={Pencil} />
      </button>
      {!rule.builtin && (
        <button
          type="button"
          className="ghost icon-button compact"
          aria-label={`Delete ${rule.pattern}`}
          {...tip('Delete')}
          onClick={onDelete}
        >
          <Icon icon={Trash2} />
        </button>
      )}
    </div>
  );
}

interface FormProps {
  initial: RuleDraft;
  /** A built-in: its kind, pattern and scope are fixed (except a turn budget's number) */
  builtin: boolean;
  submitLabel: string;
  onCancel: () => void;
  onSave: (input: GuardRuleInput) => Promise<boolean>;
}

function RuleForm({ initial, builtin, submitLabel, onCancel, onSave }: FormProps) {
  const agents = useAgents();
  const ids = { kind: useId(), pattern: useId(), action: useId(), note: useId(), scope: useId() };
  const [draft, setDraft] = useState<RuleDraft>(initial);
  const [period, setPeriod] = useState<TurnBudgetPeriod>(
    () => splitBudget(initial.pattern)?.period ?? 'day',
  );
  const [count, setCount] = useState<string>(
    () => String(splitBudget(initial.pattern)?.max ?? '') || '',
  );
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const isBudget = draft.kind === 'turn_budget';
  const patternFixed = builtin && !isBudget;
  const rooms = useRooms();
  const projects = useMemo(
    () => scopeChoices(agents, draft.scope, rooms),
    [agents, draft.scope, rooms],
  );

  const set = (patch: Partial<RuleDraft>) => {
    setProblem(null);
    setDraft((d) => ({ ...d, ...patch }));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    // An empty number would otherwise read as 0 turns: ask for it instead
    if (isBudget && count.trim() === '') {
      setProblem('A turn budget looks like 20/day or 5/session.');
      return;
    }
    const checked = checkDraft({
      ...draft,
      pattern: isBudget ? budgetPattern(count, period) : draft.pattern,
    });
    if (!checked.ok) {
      setProblem(checked.error);
      return;
    }
    setBusy(true);
    try {
      await onSave(checked.input);
    } finally {
      setBusy(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation(); // closes the form, not the whole Settings dialog
    onCancel();
  };

  return (
    <form className="guard-form" onSubmit={(e) => void submit(e)} onKeyDown={onKeyDown}>
      <div className="guard-form-grid">
        {!builtin && (
          <div className="field">
            <label className="field-label" htmlFor={ids.kind}>
              Kind
            </label>
            <Select
              id={ids.kind}
              value={draft.kind}
              onChange={(e) => set({ kind: e.target.value as GuardRuleKind })}
            >
              {GUARD_KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_NOUN[k]}
                </option>
              ))}
            </Select>
          </div>
        )}

        {isBudget ? (
          <div className="field">
            <label className="field-label" htmlFor={ids.pattern} {...tip(KIND_EXAMPLE.turn_budget)}>
              Turns
            </label>
            <span className="setting-inline">
              <input
                id={ids.pattern}
                type="number"
                min={0}
                max={999999}
                inputMode="numeric"
                value={count}
                placeholder="50"
                onChange={(e) => {
                  setProblem(null);
                  setCount(e.target.value);
                }}
              />
              <Select
                aria-label="Per"
                value={period}
                onChange={(e) => {
                  setProblem(null);
                  setPeriod(e.target.value as TurnBudgetPeriod);
                }}
              >
                <option value="day">a day</option>
                <option value="session">per session</option>
              </Select>
            </span>
          </div>
        ) : (
          <div className="field">
            <label className="field-label" htmlFor={ids.pattern} {...tip(KIND_EXAMPLE[draft.kind])}>
              Pattern
            </label>
            {patternFixed ? (
              <code className="guard-pattern guard-pattern-fixed">{draft.pattern}</code>
            ) : (
              <input
                id={ids.pattern}
                type="text"
                className="guard-pattern-input"
                value={draft.pattern}
                maxLength={300}
                placeholder={KIND_PLACEHOLDER[draft.kind]}
                spellCheck={false}
                autoFocus={!builtin}
                onChange={(e) => set({ pattern: e.target.value })}
              />
            )}
          </div>
        )}

        {!isBudget && (
          <div className="field">
            <label className="field-label" htmlFor={ids.action}>
              Action
            </label>
            <Select
              id={ids.action}
              value={draft.action}
              onChange={(e) => set({ action: e.target.value as GuardRuleAction })}
            >
              <option value="block">{ACTION_LABEL.block}</option>
              <option value="ask">{ACTION_LABEL.ask}</option>
            </Select>
          </div>
        )}

        {!builtin && (
          <div className="field">
            <label className="field-label" htmlFor={ids.scope}>
              Applies to
            </label>
            <Select
              id={ids.scope}
              value={draft.scope}
              onChange={(e) => set({ scope: e.target.value })}
            >
              <option value="global">{scopeLabel('global')}</option>
              {projects.map((path) => (
                <option key={path} value={path}>
                  {scopeLabel(path, rooms)}
                </option>
              ))}
            </Select>
          </div>
        )}

        <div className="field guard-form-wide">
          <label className="field-label" htmlFor={ids.note}>
            Note
          </label>
          <input
            id={ids.note}
            type="text"
            value={draft.note}
            maxLength={300}
            placeholder="Optional: shown when the rule steps in"
            onChange={(e) => set({ note: e.target.value })}
          />
        </div>
      </div>

      {problem && (
        <p className="field-hint" data-tone="error" role="alert">
          {problem}
        </p>
      )}
      <div className="confirm-actions">
        <button type="submit" className="secondary compact" disabled={busy}>
          {submitLabel}
        </button>
        <button type="button" className="ghost compact" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** The newest things the guard stopped, refreshed whenever a guard_block event arrives */
export function RecentBlocks() {
  const agents = useAgents();
  const [blocks, setBlocks] = useState<GuardBlock[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const names = useMemo(() => new Map(agents.map((a) => [a.config.id, a.config.name])), [agents]);

  useEffect(() => {
    let cancelled = false;
    let latest = 0;
    const load = () => {
      const mine = ++latest;
      window.crew
        .recentGuardBlocks(RECENT_LIMIT)
        .then((list) => {
          // Ignore an answer that a newer request has overtaken
          if (!cancelled && mine === latest) {
            setBlocks(list);
            setNow(Date.now());
          }
        })
        .catch(() => undefined);
    };
    load();
    const off = agentStore.subscribeEvents((_agent, event) => {
      if (event?.type === 'guard_block') load();
    });
    const clock = window.setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => {
      cancelled = true;
      off();
      window.clearInterval(clock);
    };
  }, []);

  return (
    <div className="guard-group guard-recent">
      <h4 className="guard-group-title">Recent blocks</h4>
      {blocks.length === 0 ? (
        <p className="faint small">Nothing blocked yet.</p>
      ) : (
        <ul className="guard-blocks" aria-live="polite">
          {blocks.map((block, i) => (
            <li key={`${block.ts}-${block.agentId}-${i}`} className="guard-block">
              <div className="guard-block-head">
                <strong>{names.get(block.agentId) ?? 'A removed agent'}</strong>
                <span className="faint small">{agoText(block.ts, now)}</span>
              </div>
              <span className="muted small guard-block-reason" {...tip(block.reason)}>
                {shortReason(block.reason, 140)}
              </span>
              {block.target !== '' && (
                <code className="guard-block-target" {...tip(block.target)}>
                  {shortTarget(block.target)}
                </code>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
