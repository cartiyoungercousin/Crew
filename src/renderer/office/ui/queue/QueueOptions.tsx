import { useId, type ReactNode } from 'react';
import type { AgentState } from '@shared/agent';
import type {
  FailMode,
  HoursCondition,
  PrevCondition,
  QueueItemOptions,
} from '@shared/queue/types';
import { Select } from '../Select';
import {
  EXPIRE_CHOICES,
  FAIL_CHOICES,
  PREV_CHOICES,
  TURN_LIMIT_CHOICES,
  fromLocalInput,
  toLocalInput,
} from './queueText';

interface Props {
  value: QueueItemOptions;
  onChange: (next: QueueItemOptions) => void;
  others: readonly AgentState[];
  queueDefault: FailMode;
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  const id = useId();
  return (
    <div className="q-field" role="group" aria-labelledby={id}>
      <span className="q-field-label" id={id}>
        {label}
      </span>
      <div className="q-field-body">{children}</div>
      {hint && <span className="q-field-hint">{hint}</span>}
    </div>
  );
}

export function QueueOptions({ value, onChange, others, queueDefault }: Props) {
  const c = value.conditions;
  const l = value.limits;
  const setC = (patch: Partial<QueueItemOptions['conditions']>) =>
    onChange({ ...value, conditions: { ...c, ...patch } });
  const setL = (patch: Partial<QueueItemOptions['limits']>) =>
    onChange({ ...value, limits: { ...l, ...patch } });

  const hoursKind =
    c.hours === 'any' ? 'any' : c.hours === 'outside-quiet' ? 'outside-quiet' : 'between';
  const setHours = (kind: string, span?: { start: number; end: number }) => {
    let hours: HoursCondition = 'any';
    if (kind === 'outside-quiet') hours = 'outside-quiet';
    else if (kind === 'between')
      hours = span ?? (typeof c.hours === 'object' ? c.hours : { start: 9, end: 18 });
    setC({ hours });
  };
  const range = typeof c.hours === 'object' ? c.hours : { start: 9, end: 18 };

  return (
    <div className="q-options" data-testid="queue-options">
      <Field label="Start when">
        <Select
          aria-label="Previous turn"
          value={c.prev}
          onChange={(e) => setC({ prev: e.target.value as PrevCondition })}
        >
          {PREV_CHOICES.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </Select>
        <Select
          aria-label="After another agent"
          value={c.after?.agentId ?? ''}
          onChange={(e) =>
            setC({
              after: e.target.value
                ? { agentId: e.target.value, requireOk: c.after?.requireOk ?? false }
                : null,
            })
          }
        >
          <option value="">Not after another agent</option>
          {others.map((o) => (
            <option key={o.config.id} value={o.config.id}>
              After {o.config.name} finishes
            </option>
          ))}
        </Select>
        {c.after && (
          <label className="q-check">
            <input
              type="checkbox"
              checked={c.after.requireOk}
              onChange={(e) =>
                setC({ after: { agentId: c.after!.agentId, requireOk: e.target.checked } })
              }
            />
            Only if that turn ended without an error
          </label>
        )}
        <label className="q-check">
          <input
            type="checkbox"
            checked={c.presence}
            onChange={(e) => setC({ presence: e.target.checked })}
          />
          Only while I am at my computer
        </label>
        <div className="q-row">
          <Select aria-label="Hours" value={hoursKind} onChange={(e) => setHours(e.target.value)}>
            <option value="any">Any time of day</option>
            <option value="outside-quiet">Outside my quiet hours</option>
            <option value="between">Only between...</option>
          </Select>
          {hoursKind === 'between' && (
            <span className="q-range">
              <Select
                aria-label="From hour"
                value={range.start}
                onChange={(e) =>
                  setHours('between', { start: Number(e.target.value), end: range.end })
                }
              >
                {HOURS.map((h) => (
                  <option key={h} value={h}>
                    {h}:00
                  </option>
                ))}
              </Select>
              <span aria-hidden="true">to</span>
              <Select
                aria-label="To hour"
                value={range.end}
                onChange={(e) =>
                  setHours('between', { start: range.start, end: Number(e.target.value) })
                }
              >
                {HOURS.map((h) => (
                  <option key={h} value={h}>
                    {h}:00
                  </option>
                ))}
              </Select>
            </span>
          )}
        </div>
        <label className="q-inline">
          <span>Not before</span>
          <input
            type="datetime-local"
            aria-label="Not before"
            value={toLocalInput(c.notBefore)}
            onChange={(e) => setC({ notBefore: fromLocalInput(e.target.value) })}
          />
          {c.notBefore !== null && (
            <button
              type="button"
              className="ghost compact"
              onClick={() => setC({ notBefore: null })}
            >
              Clear
            </button>
          )}
        </label>
      </Field>

      <Field
        label="If one of these does not hold"
        hint={
          value.onFail === null
            ? `The queue's choice is to ${{ skip: 'skip it', pause: 'pause the queue', wait: 'keep waiting' }[queueDefault]}. Being away or out of hours always waits unless you pick here.`
            : undefined
        }
      >
        <Select
          aria-label="If a condition fails"
          value={value.onFail ?? 'default'}
          onChange={(e) =>
            onChange({
              ...value,
              onFail: e.target.value === 'default' ? null : (e.target.value as FailMode),
            })
          }
        >
          {FAIL_CHOICES.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </Select>
      </Field>

      <Field label="Time limits">
        <label className="q-inline">
          <span>Expire if not started within</span>
          <Select
            aria-label="Expire after"
            value={String(l.expireAfterMs)}
            onChange={(e) =>
              setL({ expireAfterMs: e.target.value === 'null' ? null : Number(e.target.value) })
            }
          >
            {EXPIRE_CHOICES.map((x) => (
              <option key={String(x.ms)} value={String(x.ms)}>
                {x.label}
              </option>
            ))}
          </Select>
        </label>
        <label className="q-inline">
          <span>or by</span>
          <input
            type="datetime-local"
            aria-label="Expire at"
            value={toLocalInput(l.expireAt)}
            onChange={(e) => setL({ expireAt: fromLocalInput(e.target.value) })}
          />
        </label>
        <label className="q-inline">
          <span>Stop its turn after</span>
          <Select
            aria-label="Longest turn"
            value={String(l.maxTurnMs)}
            onChange={(e) =>
              setL({ maxTurnMs: e.target.value === 'null' ? null : Number(e.target.value) })
            }
          >
            {TURN_LIMIT_CHOICES.map((x) => (
              <option key={String(x.ms)} value={String(x.ms)}>
                {x.label}
              </option>
            ))}
          </Select>
        </label>
      </Field>
    </div>
  );
}
