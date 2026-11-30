import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { AlertTriangle, CircleAlert, Pencil, Target } from 'lucide-react';
import {
  BUDGET_LABEL,
  MAX_GOAL_LENGTH,
  budgetNote,
  budgetText,
  cleanGoal,
  parseBudgetInput,
  type BudgetState,
} from '@shared/roomGoal';
import type { Room } from '@shared/rooms';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { useRoomBudget } from './useRoomBudget';
import './roomGoal.css';

/** The mark for a level: an icon and words, so colour is never the only signal */
export function BudgetMark({ state, compact }: { state: BudgetState; compact?: boolean }) {
  const note = budgetNote(state.level);
  if (!note) return null;
  const over = state.level === 'over';
  return (
    <span className="rg-mark" data-level={state.level}>
      <Icon icon={over ? CircleAlert : AlertTriangle} />
      {compact ? (over ? 'Over' : '80%+') : note}
    </span>
  );
}

export function BudgetMeter({ state }: { state: BudgetState }) {
  if (state.level === 'none') return null;
  const pct = Math.min(100, Math.round(state.ratio * 100));
  return (
    <span
      className="rg-meter"
      data-level={state.level}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={state.budget ?? 0}
      aria-valuenow={Math.min(state.used, state.budget ?? state.used)}
      aria-label={budgetText(state)}
    >
      <span className="rg-bar" aria-hidden="true">
        <span className="rg-fill" style={{ width: `${pct}%` }} />
      </span>
      <span className="rg-text">{budgetText(state)}</span>
      <BudgetMark state={state} />
    </span>
  );
}

export function budgetLabelFor(state: BudgetState | undefined): string | null {
  const note = state ? budgetNote(state.level) : null;
  return note && state ? `${note} (${budgetText(state)})` : null;
}

export function budgetInputText(budget: number | null | undefined): string {
  if (!budget) return '';
  if (budget % 1_000_000 === 0) return `${budget / 1_000_000}m`;
  if (budget % 1_000 === 0) return `${budget / 1_000}k`;
  return String(budget);
}

async function save(roomId: string, goal: string | null, dailyBudget: number | null) {
  const result = await window.crew.setRoomGoal(roomId, { goal, dailyBudget });
  return result.ok ? null : result.error;
}

export function RoomGoalRow({ room }: { room: Room }) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const state = useRoomBudget(room);
  const goal = room.goal ?? null;
  const budget = room.dailyBudget ?? null;

  if (editing) {
    return (
      <RoomGoalEditor
        room={room}
        onCancel={() => setEditing(false)}
        onSave={async (g, b) => {
          const problem = await save(room.id, g, b);
          if (problem) setError(problem);
          else {
            setError(null);
            setEditing(false);
          }
          return problem;
        }}
        initialError={error}
      />
    );
  }

  const empty = goal === null && budget === null;
  return (
    <div className="rg-row" data-testid="room-goal-row" data-empty={empty}>
      <Icon icon={Target} />
      <button
        type="button"
        className="rg-goal ghost compact"
        onClick={() => setEditing(true)}
        {...tip('Edit the goal and the daily budget')}
      >
        {goal ?? <span className="rg-placeholder">Set a goal for this room</span>}
        <Icon icon={Pencil} />
      </button>
      {budget !== null ? (
        <BudgetMeter state={state} />
      ) : (
        <span className="rg-none">No daily budget</span>
      )}
    </div>
  );
}

function RoomGoalEditor({
  room,
  onSave,
  onCancel,
  initialError,
}: {
  room: Room;
  onSave: (goal: string | null, budget: number | null) => Promise<string | null>;
  onCancel: () => void;
  initialError: string | null;
}) {
  const [goal, setGoal] = useState(room.goal ?? '');
  const [budget, setBudget] = useState(budgetInputText(room.dailyBudget));
  const [problem, setProblem] = useState<string | null>(initialError);
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);

  const submit = async () => {
    if (busy) return;
    const g = cleanGoal(goal);
    if (!g.ok) return setProblem(g.error);
    const b = parseBudgetInput(budget);
    if (!b.ok) return setProblem(b.error);
    setBusy(true);
    const result = await onSave(g.value, b.value);
    setBusy(false);
    if (result) setProblem(result);
  };
  const onKey = (e: KeyboardEvent) => {
    // Enter saves from the two fields only: on the Cancel button it is Cancel's own click, not a
    // save
    if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
      e.preventDefault();
      void submit();
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      onCancel();
    }
  };

  return (
    <div className="rg-row rg-editing" data-testid="room-goal-editor" onKeyDown={onKey}>
      <label className="rg-field rg-field-goal">
        <span className="rg-label">Goal</span>
        <input
          ref={first}
          value={goal}
          maxLength={MAX_GOAL_LENGTH}
          placeholder="What is this room for?"
          onChange={(e) => setGoal(e.target.value)}
        />
      </label>
      <label className="rg-field rg-field-budget">
        <span className="rg-label">Daily budget (optional)</span>
        <input
          value={budget}
          placeholder="500k"
          inputMode="text"
          aria-describedby="rg-budget-help"
          onChange={(e) => setBudget(e.target.value)}
        />
      </label>
      <button
        type="button"
        className="secondary compact"
        disabled={busy}
        onClick={() => void submit()}
      >
        Save
      </button>
      <button type="button" className="ghost compact" onClick={onCancel}>
        Cancel
      </button>
      <p className="rg-help" id="rg-budget-help">
        A mark on a meter, counting the {BUDGET_LABEL}. It never stops or pauses anything.
      </p>
      {problem && (
        <p className="rg-problem" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
