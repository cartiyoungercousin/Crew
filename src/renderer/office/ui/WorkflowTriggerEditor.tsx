import { useMemo, useState } from 'react';
import {
  MIN_SCHEDULE_MINUTES,
  buildCron,
  defaultPicker,
  describeSchedule,
  describeTrigger,
  minCronGapMinutes,
  nextRuns,
  parseCron,
  pickerFromCron,
  triggerNeedsIntegration,
  type SchedulePicker,
  type Trigger,
} from '@shared/workflowTriggers';
import {
  optionInfo,
  optionOf,
  triggerFromOption,
  triggerGroups,
  type TriggerOptionId,
} from '@shared/workflowTriggerOptions';
import { useNow } from './screens/useNow';
import { Field, Warn } from './WorkflowFields';
import { Select } from './Select';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const pad = (n: number) => String(n).padStart(2, '0');

const FREQUENCIES: { id: SchedulePicker['frequency'] | 'custom'; label: string }[] = [
  { id: 'weekdays', label: 'Weekdays' },
  { id: 'daily', label: 'Every day' },
  { id: 'weekly', label: 'Every week' },
  { id: 'monthly', label: 'Every month' },
  { id: 'every_hours', label: 'Every few hours' },
  { id: 'hourly', label: 'Every hour' },
  { id: 'every_minutes', label: 'Every few minutes' },
  { id: 'custom', label: 'Custom (cron)' },
];

export function SchedulePickerField({
  cron,
  onChange,
}: {
  cron: string;
  onChange: (cron: string) => void;
}) {
  const picker = pickerFromCron(cron);
  // "Custom" stays chosen while the user types, even if the text happens to match a picker shape
  const [custom, setCustom] = useState(() => picker === null);
  const frequency: SchedulePicker['frequency'] | 'custom' =
    custom || !picker ? 'custom' : picker.frequency;
  const problem = useMemo(() => {
    if (parseCron(cron) === null)
      return 'That is not a five-field cron line (minute hour day month weekday).';
    const gap = minCronGapMinutes(cron, Date.UTC(2026, 0, 1));
    if (gap !== null && gap < MIN_SCHEDULE_MINUTES)
      return `A schedule can run at most every ${MIN_SCHEDULE_MINUTES} minutes.`;
    return null;
  }, [cron]);
  const now = useNow(60_000);
  const upcoming = useMemo(() => (problem ? [] : nextRuns(cron, now, 3)), [cron, problem, now]);
  const set = (next: SchedulePicker) => onChange(buildCron(next));

  const time = (p: Extract<SchedulePicker, { hour: number }>) => (
    <Field label="At">
      <input
        type="time"
        value={`${pad(p.hour)}:${pad(p.minute)}`}
        onChange={(e) => {
          const [h, m] = e.target.value.split(':').map(Number);
          if (Number.isFinite(h) && Number.isFinite(m)) set({ ...p, hour: h!, minute: m! });
        }}
        aria-label="Time of day"
      />
    </Field>
  );

  return (
    <div className="wfe-schedule">
      <Field label="Run">
        <Select
          value={frequency}
          onChange={(e) => {
            const next = e.target.value as SchedulePicker['frequency'] | 'custom';
            if (next === 'custom') {
              setCustom(true);
              return;
            }
            setCustom(false);
            set(defaultPicker(next));
          }}
          aria-label="How often"
        >
          {FREQUENCIES.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </Select>
      </Field>
      {!custom && picker && (
        <div className="wfe-row">
          {picker.frequency === 'weekly' && (
            <Field label="On">
              <Select
                value={picker.day}
                onChange={(e) => set({ ...picker, day: Number(e.target.value) })}
                aria-label="Day of the week"
              >
                {WEEKDAYS.map((d, i) => (
                  <option key={d} value={i}>
                    {d}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {picker.frequency === 'monthly' && (
            <Field label="On day">
              <input
                type="number"
                min={1}
                max={28}
                value={picker.dayOfMonth}
                onChange={(e) =>
                  set({
                    ...picker,
                    dayOfMonth: Math.max(1, Math.min(28, Number(e.target.value) || 1)),
                  })
                }
                aria-label="Day of the month"
              />
            </Field>
          )}
          {(picker.frequency === 'daily' ||
            picker.frequency === 'weekdays' ||
            picker.frequency === 'weekly' ||
            picker.frequency === 'monthly') &&
            time(picker)}
          {picker.frequency === 'every_hours' && (
            <Field label="Every">
              <Select
                value={picker.hours}
                onChange={(e) => set({ ...picker, hours: Number(e.target.value) })}
                aria-label="Every how many hours"
              >
                {[1, 2, 3, 4, 6, 8, 12].map((h) => (
                  <option key={h} value={h}>
                    {h === 1 ? '1 hour' : `${h} hours`}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {picker.frequency === 'hourly' && (
            <Field label="At minute">
              <input
                type="number"
                min={0}
                max={59}
                value={picker.minute}
                onChange={(e) =>
                  set({ ...picker, minute: Math.max(0, Math.min(59, Number(e.target.value) || 0)) })
                }
                aria-label="Minute of the hour"
              />
            </Field>
          )}
          {picker.frequency === 'every_minutes' && (
            <Field label="Every">
              <Select
                value={picker.minutes}
                onChange={(e) => set({ ...picker, minutes: Number(e.target.value) })}
                aria-label="Every how many minutes"
              >
                {[5, 10, 15, 20, 30].map((m) => (
                  <option key={m} value={m}>
                    {m} minutes
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
      )}
      <div className="wfe-cron">
        <span className="wfe-sentence" data-testid="schedule-sentence">
          {problem ? 'Not a valid schedule' : describeSchedule(cron)}
        </span>
        {custom ? (
          <input
            type="text"
            className="wfe-cron-input"
            value={cron}
            spellCheck={false}
            onChange={(e) => onChange(e.target.value)}
            aria-label="Cron line"
          />
        ) : (
          <code className="wfe-cron-text" data-testid="schedule-cron">
            {cron}
          </code>
        )}
      </div>
      {problem && <span className="wfe-error">{problem}</span>}
      {upcoming.length > 0 && (
        <span className="wfe-hint">
          Next:{' '}
          {upcoming
            .map((t) =>
              new Date(t).toLocaleString([], {
                weekday: 'short',
                hour: 'numeric',
                minute: '2-digit',
              }),
            )
            .join(', ')}
        </span>
      )}
      <span className="wfe-hint">
        Runs only while Crew is open. A time that passed while it was closed is skipped, never
        caught up.
      </span>
    </div>
  );
}

/** What starts the workflow: the menu, and the fields of the chosen trigger */
export function WorkflowTriggerEditor({
  trigger,
  room,
  onChange,
}: {
  trigger: Trigger;
  /** The workflow's room folder, the starting point for folder and branch triggers */
  room: string;
  onChange: (trigger: Trigger) => void;
}) {
  const id = optionOf(trigger);
  const info = optionInfo(id);
  const needs = triggerNeedsIntegration(trigger);
  return (
    <div className="wfe-trigger">
      <Field label="Starts when">
        <Select
          value={id}
          onChange={(e) =>
            onChange(triggerFromOption(e.target.value as TriggerOptionId, trigger, room))
          }
          aria-label="Trigger"
        >
          {triggerGroups().map((group) => (
            <optgroup key={group.title} label={group.title}>
              {group.options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                  {o.needsIntegration ? ' (needs integration)' : ''}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
      </Field>
      <span className="wfe-hint">{info.hint}</span>
      {trigger.kind === 'schedule' && (
        <SchedulePickerField
          cron={trigger.cron}
          onChange={(cron) => onChange({ kind: 'schedule', cron })}
        />
      )}
      {trigger.kind === 'folder' && (
        <>
          <Field label="Folder to watch">
            <input
              type="text"
              value={trigger.path}
              onChange={(e) => onChange({ ...trigger, path: e.target.value })}
              spellCheck={false}
              aria-label="Folder to watch"
            />
          </Field>
          <Field label="Only files matching (optional)" hint="For example src/** or **/*.md">
            <input
              type="text"
              value={trigger.glob}
              onChange={(e) => onChange({ ...trigger, glob: e.target.value })}
              placeholder="src/**"
              spellCheck={false}
              aria-label="File pattern"
            />
          </Field>
        </>
      )}
      {trigger.kind === 'branch' && (
        <>
          <Field label="Repository folder">
            <input
              type="text"
              value={trigger.repo}
              onChange={(e) => onChange({ ...trigger, repo: e.target.value })}
              spellCheck={false}
              aria-label="Repository folder"
            />
          </Field>
          <Field label="Branch (empty = any)">
            <input
              type="text"
              value={trigger.branch}
              onChange={(e) => onChange({ ...trigger, branch: e.target.value })}
              placeholder="main"
              spellCheck={false}
              aria-label="Branch"
            />
          </Field>
        </>
      )}
      {trigger.kind === 'task' && (
        <>
          <Field label="Lane (empty = any)">
            <input
              type="text"
              value={trigger.lane}
              onChange={(e) => onChange({ ...trigger, lane: e.target.value })}
              aria-label="Task lane"
            />
          </Field>
          <label className="wf-check">
            <input
              type="checkbox"
              checked={trigger.requireNext === true}
              onChange={(e) => onChange({ ...trigger, requireNext: e.target.checked })}
            />
            Only when another card is waiting
          </label>
        </>
      )}
      {trigger.kind === 'github' && (
        <Field label="Label (optional)">
          <input
            type="text"
            value={trigger.label}
            onChange={(e) => onChange({ ...trigger, label: e.target.value })}
            aria-label="GitHub label"
          />
        </Field>
      )}
      {needs && (
        <Warn>
          This trigger needs an integration that is not available yet. The workflow can be saved but
          not armed.
        </Warn>
      )}
      {trigger.kind !== 'schedule' && (
        <span className="wfe-sentence" data-testid="trigger-sentence">
          {describeTrigger(trigger)}
        </span>
      )}
    </div>
  );
}
