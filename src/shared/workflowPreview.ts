// The dry-run preview (Workflows v2 A6)

import { describeCondition } from './workflowFacts';
import {
  confirmStartText,
  flattenSteps,
  hasErrors,
  needsUnavailableFeature,
  validateWorkflow,
  worstCaseTurns,
  type Step,
  type Workflow,
  type WorkflowIssue,
} from './workflow';
import { resolveCheckCommand } from './workflowCheck';
import {
  availableVariables,
  effectiveTemplate,
  renderTemplate,
  usesUntrustedInput,
  type UpstreamStep,
} from './workflowTemplate';
import { describeTrigger, TRIGGER_FACT_NAMES } from './workflowTriggers';

export interface PreviewAgent {
  id: string;
  name: string;
  workspacePath: string;
  roomId?: string | null;
}

export interface PreviewContext {
  agents: readonly PreviewAgent[];
  rooms?: readonly { id: string; name: string }[];
  // `{input}` as typed (a manual start) or '' (the preview of an armed workflow).
  input: string;
  /** Today, YYYY-MM-DD */
  today: string;
  allowedChecksFor: (workspace: string) => string[];
  testCommandFor: (workspace: string) => string;
}

export interface PathLine {
  position: number;
  depth: number;
  text: string;
}

export interface PreviewInstruction {
  position: number;
  stepName: string;
  agents: string[];
  text: string;
  // The text includes words from outside (an issue or PR): flagged, with the default guard note
  // added
  untrusted: boolean;
}

export interface PreviewCheck {
  position: number;
  stepName: string;
  workspace: string;
  command: string | null;
  error?: string;
}

export interface PreviewGate {
  position: number;
  stepName: string;
  mode: string;
  prompt: string;
}

export interface DryRunPreview {
  workflowName: string;
  triggerText: string;
  room: string;
  worstCaseTurns: number;
  confirmText: string;
  path: PathLine[];
  instructions: PreviewInstruction[];
  checks: PreviewCheck[];
  gates: PreviewGate[];
  untrustedInput: boolean;
  issues: WorkflowIssue[];
  canStart: boolean;
  blocker: string | null;
}

export function resolveRoom(
  workflow: Pick<Workflow, 'workspacePath' | 'steps'>,
  agents: readonly PreviewAgent[],
): string {
  if (workflow.workspacePath !== '') return workflow.workspacePath;
  for (const { step } of flattenSteps(workflow.steps)) {
    const first =
      step.kind === 'agent' ? step.agent : step.kind === 'fanout' ? step.lanes[0] : undefined;
    const id =
      first?.mode === 'fixed'
        ? first.agentId
        : first?.mode === 'rotation'
          ? first.agentIds[0]
          : undefined;
    const agent = agents.find((a) => a.id === id);
    if (agent) return agent.workspacePath;
  }
  return agents[0]?.workspacePath ?? '';
}

export const roomName = (workspace: string): string =>
  workspace
    .replace(/[\\/]+$/, '')
    .split(/[\\/]/)
    .pop() ?? workspace;

export function placeholderValues(
  upstream: readonly UpstreamStep[],
  base: {
    input: string;
    today: string;
    room: string;
    previousAgent: string;
    stepNumber: number;
    previousName: string | null;
  },
): Record<string, string> {
  const values: Record<string, string> = {};
  for (const name of availableVariables(upstream)) values[name] = `(${name})`;
  for (const fact of TRIGGER_FACT_NAMES) values[`trigger.${fact}`] = `(trigger ${fact})`;
  for (const step of upstream) {
    for (const key of Object.keys(values)) {
      if (key.startsWith(`steps.${step.name}.`))
        values[key] = `(${key.slice(`steps.${step.name}.`.length)} of ${step.name})`;
    }
  }
  values.input = base.input === '' ? '(what you type, or what fired the trigger)' : base.input;
  values.previousResult = base.previousName === null ? '' : `(reply of ${base.previousName})`;
  values.previousAgent = base.previousAgent;
  values.stepNumber = String(base.stepNumber);
  values.date = base.today;
  values['room.name'] = base.room;
  values['run.input'] = values.input;
  values['run.id'] = '(run id)';
  values['run.startedAt'] = '(start time)';
  return values;
}

const agentNames = (ids: readonly string[], agents: readonly PreviewAgent[]): string[] =>
  ids.map((id) => agents.find((a) => a.id === id)?.name ?? 'removed agent');

function refIds(step: Step): string[] {
  if (step.kind === 'agent')
    return step.agent.mode === 'fixed'
      ? [step.agent.agentId]
      : step.agent.mode === 'rotation'
        ? step.agent.agentIds
        : [];
  if (step.kind === 'fanout')
    return step.lanes.flatMap((l) => (l.mode === 'fixed' ? [l.agentId] : []));
  return [];
}

export function buildDryRun(workflow: Workflow, ctx: PreviewContext): DryRunPreview {
  const room = resolveRoom(workflow, ctx.agents);
  const issues = validateWorkflow(workflow, {
    agentIds: ctx.agents.map((a) => a.id),
    workspaceOf: (id) => ctx.agents.find((a) => a.id === id)?.workspacePath,
    ...(ctx.rooms
      ? { rooms: ctx.rooms, roomOf: (id: string) => ctx.agents.find((a) => a.id === id)?.roomId }
      : {}),
  });
  const path: PathLine[] = [];
  const instructions: PreviewInstruction[] = [];
  const checks: PreviewCheck[] = [];
  const gates: PreviewGate[] = [];
  let untrustedInput = false;

  const checkOf = (position: number, stepName: string, command: string): PreviewCheck => {
    const resolved = resolveCheckCommand(
      command,
      ctx.allowedChecksFor(room),
      ctx.testCommandFor(room),
    );
    return resolved.ok
      ? { position, stepName, workspace: room, command: resolved.command }
      : { position, stepName, workspace: room, command: null, error: resolved.error };
  };

  const flat = flattenSteps(workflow.steps);
  const posOf = new Map(flat.map((f) => [f.step.id, f.position]));
  let previous: { name: string; agentName: string } | null = null;
  let agentSteps = 0;

  const visit = (
    list: readonly Step[],
    depth: number,
    upstreamIn: UpstreamStep[],
  ): UpstreamStep[] => {
    let upstream = [...upstreamIn];
    for (const step of list) {
      const position = posOf.get(step.id) ?? 0;
      const line = (text: string, d = depth) => path.push({ position, depth: d, text });
      const me: UpstreamStep = {
        name: step.name,
        kind: step.kind,
        ...(step.kind === 'gate' ? { gateMode: step.mode } : {}),
      };
      switch (step.kind) {
        case 'agent': {
          const names = agentNames(refIds(step), ctx.agents);
          line(
            step.agent.mode === 'rotation'
              ? `Agent turn: next in rotation (${names.join(', ')})`
              : `Agent turn: ${names[0] ?? 'pick an agent'}`,
          );
          const template = effectiveTemplate(agentSteps, step.instruction);
          const values = placeholderValues(upstream, {
            input: ctx.input,
            today: ctx.today,
            room: roomName(room),
            previousAgent: previous?.agentName ?? '',
            stepNumber: position + 1,
            previousName: previous?.name ?? null,
          });
          const untrusted = usesUntrustedInput(template);
          untrustedInput ||= untrusted;
          instructions.push({
            position,
            stepName: step.name,
            agents: names,
            text: renderTemplate(template, values),
            untrusted,
          });
          previous = { name: step.name, agentName: names[0] ?? '' };
          agentSteps++;
          break;
        }
        case 'check': {
          const c = checkOf(position, step.name, step.command);
          checks.push(c);
          line(
            `Check: ${c.command ?? 'cannot run'}${step.expect === 'any' ? '' : ` (must ${step.expect === 'pass' ? 'pass' : 'fail'})`}`,
          );
          break;
        }
        case 'gate': {
          const text =
            step.mode === 'approve'
              ? 'Owner gate: approve or reject'
              : step.mode === 'review'
                ? 'Owner gate: review (accept or send back)'
                : 'Owner gate: pick the winner';
          line(text);
          gates.push({ position, stepName: step.name, mode: step.mode, prompt: step.prompt });
          break;
        }
        case 'condition': {
          line(`If ${describeCondition(step.when)}`);
          visit(step.then, depth + 1, upstream);
          path.push({ position, depth, text: 'Otherwise' });
          visit(step.else, depth + 1, upstream);
          break;
        }
        case 'fanout': {
          const names = agentNames(refIds(step), ctx.agents);
          line(`Fan out to ${names.join(', ')} (${names.length} turns, each in its own worktree)`);
          const values = placeholderValues(upstream, {
            input: ctx.input,
            today: ctx.today,
            room: roomName(room),
            previousAgent: previous?.agentName ?? '',
            stepNumber: position + 1,
            previousName: previous?.name ?? null,
          });
          const template = effectiveTemplate(agentSteps, step.instruction);
          const untrusted = usesUntrustedInput(template);
          untrustedInput ||= untrusted;
          instructions.push({
            position,
            stepName: step.name,
            agents: names,
            text: renderTemplate(template, values),
            untrusted,
          });
          if (step.check !== null) checks.push(checkOf(position, step.name, step.check));
          agentSteps++;
          break;
        }
        case 'loop': {
          line(`Repeat up to ${step.max} times until ${describeCondition(step.until)}`);
          const inner = visit(step.body, depth + 1, upstream);
          path.push({ position, depth: depth + 1, text: 'If the limit is reached: owner gate' });
          gates.push({
            position,
            stepName: step.name,
            mode: 'loop_max',
            prompt: `The loop reached its limit of ${step.max}.`,
          });
          upstream = [...inner];
          break;
        }
        case 'wait':
          line(
            step.wait.mode === 'delay'
              ? `Wait ${step.wait.seconds} seconds`
              : `Wait until ${step.wait.time}`,
          );
          break;
        case 'notify':
          line(`Notify (${step.channel})`);
          break;
        case 'handoff':
          line(
            `Hand off to ${ctx.agents.find((a) => a.id === step.agentId)?.name ?? 'an agent'} in ${ctx.rooms?.find((r) => r.id === step.room)?.name ?? 'another room'} (0 turns)`,
          );
          break;
        case 'stage':
          line(`Stage: ${step.action.replace('_', ' ')}`);
          break;
      }
      upstream = [...upstream.filter((u) => u.name !== me.name), me];
    }
    return upstream;
  };
  visit(workflow.steps, 0, []);

  const turns = worstCaseTurns(workflow.steps);
  const unavailable = needsUnavailableFeature(issues);
  const firstError = issues.find((i) => i.severity === 'error');
  const badCheck = checks.find((c) => c.command === null);
  const blocker = hasErrors(issues)
    ? (firstError?.message ?? 'This workflow has a problem.')
    : unavailable
      ? unavailable.message
      : badCheck
        ? `Check "${badCheck.stepName}": ${badCheck.error ?? 'cannot run'}`
        : null;

  return {
    workflowName: workflow.name,
    triggerText: describeTrigger(workflow.trigger),
    room,
    worstCaseTurns: turns,
    confirmText: confirmStartText(turns),
    path,
    instructions,
    checks,
    gates,
    untrustedInput,
    issues,
    canStart: blocker === null,
    blocker,
  };
}
