import { useMemo } from 'react';
import type { AgentState } from '@shared/agent';
import {
  DEFAULT_LOOP_MAX,
  EXECUTABLE_STAGE_ACTIONS,
  MAX_CHECK_TIMEOUT_SECONDS,
  MAX_LOOP_MAX,
  MAX_NOTIFY_TEXT,
  MAX_STEP_NAME,
  MAX_WAIT_SECONDS,
  MIN_LOOP_MAX,
  STAGE_ACTIONS,
  flattenSteps,
  type CheckStep,
  type FanoutStep,
  type GateStep,
  type NotifyChannel,
  type Step,
  type WorkflowIssue,
} from '@shared/workflow';
import {
  GATE_MODE_LABEL,
  STAGE_LABEL,
  chipGroups,
  conditionSources,
  formatSeconds,
  upstreamOf,
  type WorkflowDraftModel,
} from '@shared/workflowEditorModel';
import { allowedCheckCommands } from '@shared/workflowCheck';
import { resolveRoom, roomName } from '@shared/workflowPreview';
import { testCommandFor } from '@shared/settings';
import { roomOfAgent } from '@shared/rooms';
import { useRooms } from '../../shared/roomStores';
import { useSettings } from '../../shared/useSettings';
import {
  AgentRefField,
  CheckAllowList,
  ConditionFields,
  Field,
  LanesField,
  TemplateField,
  Warn,
} from './WorkflowFields';
import { Select } from './Select';

export interface StepFormProps {
  step: Step;
  draft: WorkflowDraftModel;
  agents: readonly AgentState[];
  issues: readonly WorkflowIssue[];
  /** Change one step's fields */
  update: (id: string, change: (step: Step) => Step) => void;
  select: (id: string) => void;
  readOnly?: boolean;
}

const NOTIFY_LABEL: Record<NotifyChannel, string> = {
  buddy: 'A flag on the buddy',
  call: 'A call',
  sound: 'A sound',
  os: 'A system notification',
};

export function useWorkflowRoom(draft: WorkflowDraftModel, agents: readonly AgentState[]) {
  const settings = useSettings();
  return useMemo(() => {
    const preview = agents.map((a) => ({
      id: a.config.id,
      name: a.config.name,
      workspacePath: a.config.workspacePath,
    }));
    const workspace = resolveRoom(draft, preview);
    const testCommand = testCommandFor(settings, workspace);
    const allowed = allowedCheckCommands(
      { checkCommands: settings['workflows.checkCommands'], testCommand },
      workspace,
    );
    return { workspace, name: roomName(workspace), testCommand, allowed };
  }, [draft, agents, settings]);
}

export function WorkflowStepForm({
  step,
  draft,
  agents,
  issues,
  update,
  select,
  readOnly,
}: StepFormProps) {
  const room = useWorkflowRoom(draft, agents);
  const rooms = useRooms();
  const flatIndex = flattenSteps(draft.steps).find((f) => f.step.id === step.id)?.position ?? 0;
  const chips = chipGroups(draft.steps, step.id, draft.trigger, flatIndex);
  const set = <T extends Step>(change: (s: T) => T) => update(step.id, (s) => change(s as T));
  const upstream = (forCondition: boolean) => upstreamOf(draft.steps, step.id, { forCondition });

  // A step's own problems, written by the validator. Warnings are notes, errors are red.
  const problems = issues.map((i) => (
    <span
      key={`${i.kind}-${i.message}`}
      className={i.severity === 'error' ? 'wfe-error' : 'wfe-warn'}
    >
      {i.message}
    </span>
  ));

  const body = (() => {
    switch (step.kind) {
      case 'agent':
        return (
          <>
            <AgentRefField
              label="Agent"
              value={step.agent}
              agents={agents}
              onChange={(agent) => set<typeof step>((s) => ({ ...s, agent }))}
            />
            <TemplateField
              label="Instruction"
              value={step.instruction}
              onChange={(instruction) => set<typeof step>((s) => ({ ...s, instruction }))}
              chips={chips}
              placeholder={flatIndex === 0 ? 'Default: {input}' : 'Default: the previous result'}
              hint="Variables are filled in as plain text when the step runs."
            />
          </>
        );
      case 'check':
        return (
          <>
            <Field label="Command" hint={`Runs in ${room.name || 'the room'}. Zero agent turns.`}>
              <Select
                value={step.command}
                onChange={(e) => set<CheckStep>((s) => ({ ...s, command: e.target.value }))}
                aria-label="Command"
              >
                <option value="">
                  The room's test command{room.testCommand ? `: ${room.testCommand}` : ' (not set)'}
                </option>
                {step.command !== '' && !room.allowed.includes(step.command) && (
                  <option value={step.command}>{step.command} (not allowed here)</option>
                )}
                {room.allowed
                  .filter((c) => c !== room.testCommand)
                  .map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
              </Select>
            </Field>
            <CheckAllowList
              workspace={room.workspace}
              roomName={room.name}
              testCommand={room.testCommand}
            />
            <div className="wfe-row">
              <Field label="Expect">
                <Select
                  value={step.expect}
                  onChange={(e) =>
                    set<CheckStep>((s) => ({ ...s, expect: e.target.value as CheckStep['expect'] }))
                  }
                  aria-label="Expect"
                >
                  <option value="any">Either result is fine</option>
                  <option value="pass">It must pass</option>
                  <option value="fail">It must fail (reproduce a bug)</option>
                </Select>
              </Field>
              <Field label="Time limit (seconds)">
                <input
                  type="number"
                  min={1}
                  max={MAX_CHECK_TIMEOUT_SECONDS}
                  value={step.timeoutSeconds}
                  onChange={(e) =>
                    set<CheckStep>((s) => ({
                      ...s,
                      timeoutSeconds: Math.max(
                        1,
                        Math.min(
                          MAX_CHECK_TIMEOUT_SECONDS,
                          Math.floor(Number(e.target.value) || 1),
                        ),
                      ),
                    }))
                  }
                  aria-label="Time limit in seconds"
                />
              </Field>
            </div>
          </>
        );
      case 'gate':
        return (
          <>
            <Field label="You decide by">
              <Select
                value={step.mode}
                onChange={(e) =>
                  set<GateStep>((s) => ({ ...s, mode: e.target.value as GateStep['mode'] }))
                }
                aria-label="Gate type"
              >
                {(Object.keys(GATE_MODE_LABEL) as GateStep['mode'][]).map((m) => (
                  <option key={m} value={m}>
                    {GATE_MODE_LABEL[m]}
                  </option>
                ))}
              </Select>
            </Field>
            <TemplateField
              label="What to tell you"
              value={step.prompt}
              rows={2}
              onChange={(prompt) => set<GateStep>((s) => ({ ...s, prompt }))}
              chips={chips}
              placeholder="Approve the plan before anything gets built."
            />
            {step.mode !== 'pick' && (
              <Field label={step.mode === 'review' ? 'If you send it back' : 'If you reject'}>
                <Select
                  value={step.onNegative}
                  onChange={(e) =>
                    set<GateStep>((s) => ({
                      ...s,
                      onNegative: e.target.value as GateStep['onNegative'],
                    }))
                  }
                  aria-label="When you say no"
                >
                  <option value="stop">End the run</option>
                  <option value="continue">Carry on to the next step</option>
                </Select>
              </Field>
            )}
            {step.mode === 'pick' && (
              <span className="wfe-hint">
                Shows each version side by side: check result, size of the change, files and time.
              </span>
            )}
          </>
        );
      case 'condition':
        return (
          <ConditionFields
            condition={step.when}
            sources={(fact) => conditionSources(upstream(false), fact)}
            onChange={(when) => set<typeof step>((s) => ({ ...s, when }))}
          />
        );
      case 'fanout':
        return (
          <>
            <LanesField
              lanes={step.lanes}
              agents={agents}
              onChange={(lanes) => set<FanoutStep>((s) => ({ ...s, lanes }))}
            />
            <TemplateField
              label="Task for every lane"
              value={step.instruction}
              onChange={(instruction) => set<FanoutStep>((s) => ({ ...s, instruction }))}
              chips={chips}
              placeholder="Default: {input}"
            />
            <Field label="Check each lane">
              <Select
                value={step.check === null ? 'none' : step.check === '' ? 'test' : 'cmd'}
                onChange={(e) =>
                  set<FanoutStep>((s) => ({
                    ...s,
                    check:
                      e.target.value === 'none'
                        ? null
                        : e.target.value === 'test'
                          ? ''
                          : (room.allowed.find((c) => c !== room.testCommand) ?? ''),
                  }))
                }
                aria-label="Check each lane"
              >
                <option value="none">No check</option>
                <option value="test">The room's test command</option>
                {room.allowed.some((c) => c !== room.testCommand) && (
                  <option value="cmd">Another allowed command</option>
                )}
              </Select>
            </Field>
            {step.check !== null && step.check !== '' && (
              <Field label="Command">
                <Select
                  value={step.check}
                  onChange={(e) => set<FanoutStep>((s) => ({ ...s, check: e.target.value }))}
                  aria-label="Lane check command"
                >
                  {room.allowed
                    .filter((c) => c !== room.testCommand)
                    .map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                </Select>
              </Field>
            )}
            <span className="wfe-hint">
              Each agent works in its own worktree. A Pick gate follows, and the versions you do not
              pick are kept until you discard them. Up to {step.lanes.length} turns.
            </span>
          </>
        );
      case 'loop':
        return (
          <>
            <Field label={`Repeat at most (${MIN_LOOP_MAX} to ${MAX_LOOP_MAX})`}>
              <input
                type="number"
                min={MIN_LOOP_MAX}
                max={MAX_LOOP_MAX}
                value={step.max}
                onChange={(e) =>
                  set<typeof step>((s) => ({
                    ...s,
                    max: Math.max(
                      MIN_LOOP_MAX,
                      Math.min(
                        MAX_LOOP_MAX,
                        Math.floor(Number(e.target.value) || DEFAULT_LOOP_MAX),
                      ),
                    ),
                  }))
                }
                aria-label="Repeat at most"
              />
            </Field>
            <span className="wfe-label">Stop early when</span>
            <ConditionFields
              condition={step.until}
              sources={(fact) => conditionSources(upstream(true), fact)}
              onChange={(until) => set<typeof step>((s) => ({ ...s, until }))}
            />
            <span className="wfe-hint">
              Hitting the limit asks you what to do next. A loop cannot hold another loop.
            </span>
          </>
        );
      case 'wait':
        return (
          <>
            <Field label="Wait">
              <Select
                value={step.wait.mode}
                onChange={(e) =>
                  set<typeof step>((s) => ({
                    ...s,
                    wait:
                      e.target.value === 'until'
                        ? { mode: 'until', time: '09:00' }
                        : { mode: 'delay', seconds: 60 },
                  }))
                }
                aria-label="Wait type"
              >
                <option value="delay">For a while</option>
                <option value="until">Until a time of day</option>
              </Select>
            </Field>
            {step.wait.mode === 'delay' ? (
              <DelayField
                seconds={step.wait.seconds}
                onChange={(seconds) =>
                  set<typeof step>((s) => ({ ...s, wait: { mode: 'delay', seconds } }))
                }
              />
            ) : (
              <Field label="Until">
                <input
                  type="time"
                  value={step.wait.time}
                  onChange={(e) =>
                    set<typeof step>((s) => ({
                      ...s,
                      wait: { mode: 'until', time: e.target.value },
                    }))
                  }
                  aria-label="Until a time"
                />
              </Field>
            )}
            <span className="wfe-hint">Up to 24 hours. No agent turns.</span>
          </>
        );
      case 'notify':
        return (
          <>
            <Field label="Tell you with">
              <Select
                value={step.channel}
                onChange={(e) =>
                  set<typeof step>((s) => ({ ...s, channel: e.target.value as NotifyChannel }))
                }
                aria-label="Channel"
              >
                {(Object.keys(NOTIFY_LABEL) as NotifyChannel[]).map((c) => (
                  <option key={c} value={c}>
                    {NOTIFY_LABEL[c]}
                  </option>
                ))}
              </Select>
            </Field>
            <TemplateField
              label="Message"
              value={step.text}
              rows={2}
              onChange={(text) =>
                set<typeof step>((s) => ({ ...s, text: text.slice(0, MAX_NOTIFY_TEXT) }))
              }
              chips={chips}
              placeholder="The fix loop finished."
            />
          </>
        );
      case 'handoff': {
        const inThatRoom = agents.filter(
          (a) => a.config.adapter !== 'external' && roomOfAgent(a, rooms) === step.room,
        );
        return (
          <>
            <Field
              label="Room"
              hint="The run's folder goes through the mail chute to this room. Zero agent turns."
            >
              <Select
                value={step.room}
                onChange={(e) =>
                  set<typeof step>((s) => ({ ...s, room: e.target.value, agentId: '' }))
                }
                aria-label="Room"
              >
                <option value="">Pick a room</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Agent there">
              <Select
                value={step.agentId}
                disabled={step.room === ''}
                onChange={(e) => set<typeof step>((s) => ({ ...s, agentId: e.target.value }))}
                aria-label="Agent in that room"
              >
                <option value="">{step.room === '' ? 'Pick a room first' : 'Pick an agent'}</option>
                {inThatRoom.map((a) => (
                  <option key={a.config.id} value={a.config.id}>
                    {a.config.name}
                  </option>
                ))}
              </Select>
            </Field>
            <TemplateField
              label="Note"
              value={step.note}
              onChange={(note) => set<typeof step>((s) => ({ ...s, note }))}
              chips={chips}
              placeholder="Optional: a line on the folder's label."
            />
          </>
        );
      }
      case 'stage': {
        const destructive = !EXECUTABLE_STAGE_ACTIONS.includes(step.action);
        const gate = findGateBefore(draft.steps, step.id);
        return (
          <>
            <Field label="Git step">
              <Select
                value={step.action}
                onChange={(e) =>
                  set<typeof step>((s) => ({ ...s, action: e.target.value as typeof step.action }))
                }
                aria-label="Git step"
              >
                {STAGE_ACTIONS.map((a) => (
                  <option key={a} value={a}>
                    {STAGE_LABEL[a]}
                    {EXECUTABLE_STAGE_ACTIONS.includes(a) ? '' : ' (needs GitHub)'}
                  </option>
                ))}
              </Select>
            </Field>
            <TemplateField
              label={
                step.action === 'commit'
                  ? 'Commit message'
                  : step.action === 'tag'
                    ? 'Tag'
                    : step.action === 'branch'
                      ? 'Branch name'
                      : 'Title'
              }
              value={step.text}
              rows={2}
              onChange={(text) => set<typeof step>((s) => ({ ...s, text }))}
              chips={chips}
            />
            <div className="wfe-gatenote" data-destructive={destructive || undefined}>
              <strong>Always behind your gate.</strong>
              <span>
                {gate
                  ? `The ${GATE_MODE_LABEL[gate.mode].toLowerCase()} gate "${gate.name}" right before this step decides.`
                  : 'Put an approval gate right before this step.'}
              </span>
              {gate && (
                <button type="button" className="secondary compact" onClick={() => select(gate.id)}>
                  Edit the gate
                </button>
              )}
            </div>
            {destructive && (
              <Warn>
                This one needs the GitHub integration, which is not available yet. It cannot run
                until then.
              </Warn>
            )}
          </>
        );
      }
    }
  })();

  return (
    <fieldset className="wfe-form" disabled={readOnly} data-kind={step.kind}>
      <Field label={`Name (used as {steps.${step.name}.…})`} className="wfe-name">
        <input
          type="text"
          value={step.name}
          maxLength={MAX_STEP_NAME}
          spellCheck={false}
          onChange={(e) =>
            update(step.id, (s) => ({
              ...s,
              name: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'),
            }))
          }
          aria-label="Step name"
        />
      </Field>
      {body}
      {problems.length > 0 && <div className="wfe-problems">{problems}</div>}
    </fieldset>
  );
}

function findGateBefore(steps: readonly Step[], id: string): GateStep | null {
  let found: GateStep | null = null;
  const walk = (list: readonly Step[]) => {
    list.forEach((s, i) => {
      if (s.id === id && i > 0) {
        const before = list[i - 1];
        if (before?.kind === 'gate') found = before;
      }
      if (s.kind === 'condition') {
        walk(s.then);
        walk(s.else);
      } else if (s.kind === 'loop') walk(s.body);
    });
  };
  walk(steps);
  return found;
}

const UNITS = [
  { id: 'seconds', label: 'seconds', factor: 1 },
  { id: 'minutes', label: 'minutes', factor: 60 },
  { id: 'hours', label: 'hours', factor: 3600 },
] as const;

/** A delay as a number and a unit, stored as seconds (1 second to 24 hours) */
function DelayField({
  seconds,
  onChange,
}: {
  seconds: number;
  onChange: (seconds: number) => void;
}) {
  const unit =
    seconds >= 3600 && seconds % 3600 === 0
      ? UNITS[2]
      : seconds >= 60 && seconds % 60 === 0
        ? UNITS[1]
        : UNITS[0];
  const shown = seconds / unit.factor;
  const clamp = (n: number) => Math.max(1, Math.min(MAX_WAIT_SECONDS, Math.round(n)));
  return (
    <div className="wfe-row">
      <Field label="For">
        <input
          type="number"
          min={1}
          value={Number.isFinite(shown) ? shown : 1}
          onChange={(e) => onChange(clamp((Number(e.target.value) || 1) * unit.factor))}
          aria-label="Wait for"
        />
      </Field>
      <Field label="Unit">
        <Select
          value={unit.id}
          onChange={(e) => {
            const next = UNITS.find((u) => u.id === e.target.value) ?? UNITS[0];
            onChange(clamp(shown * next.factor));
          }}
          aria-label="Unit"
        >
          {UNITS.map((u) => (
            <option key={u.id} value={u.id}>
              {u.label}
            </option>
          ))}
        </Select>
      </Field>
      <span className="wfe-hint">{formatSeconds(seconds)}</span>
    </div>
  );
}
