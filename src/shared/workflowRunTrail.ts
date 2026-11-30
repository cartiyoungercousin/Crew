import { flattenSteps, type Step, type WorkflowRunView, type WorkflowStepStatus } from './workflow';
import type { BoardEdge } from './workflowBoardLayout';
import type { RunEvent } from './workflowHistory';

export type NodeMark = 'waiting' | 'running' | 'waiting_owner' | 'done' | 'failed' | 'skipped';

export interface TrailState {
  marks: Map<string, NodeMark>;
  visited: string[];
  /** The step being driven now (the face magnet sits on it), or null */
  current: string | null;
  // Which way each condition went.
  branchTaken: Map<string, 'then' | 'else'>;
  laps: Map<string, number>;
  looped: Set<string>;
  checks: Map<string, { passed: boolean; exitCode: number }>;
  ended: 'done' | 'stopped' | null;
  paused: boolean;
}

export function emptyTrail(steps: readonly Step[]): TrailState {
  const marks = new Map<string, NodeMark>();
  for (const f of flattenSteps(steps)) marks.set(f.step.id, 'waiting');
  return {
    marks,
    visited: [],
    current: null,
    branchTaken: new Map(),
    laps: new Map(),
    looped: new Set(),
    checks: new Map(),
    ended: null,
    paused: false,
  };
}

const MARK_OF: Record<WorkflowStepStatus, NodeMark> = {
  waiting: 'waiting',
  handing_off: 'running',
  queued: 'running',
  running: 'running',
  waiting_owner: 'waiting_owner',
  done: 'done',
  failed: 'failed',
  skipped: 'skipped',
};

const REACHED: readonly NodeMark[] = ['running', 'waiting_owner', 'done', 'failed'];

/** Which branch of a condition a run took, read from which branch's steps were reached */
function branchesFromMarks(steps: readonly Step[], trail: TrailState): void {
  for (const { step } of flattenSteps(steps)) {
    if (step.kind !== 'condition' || trail.branchTaken.has(step.id)) continue;
    const reached = (list: readonly Step[]) =>
      flattenSteps(list).some((f) => REACHED.includes(trail.marks.get(f.step.id) ?? 'waiting'));
    if (reached(step.then)) trail.branchTaken.set(step.id, 'then');
    else if (reached(step.else)) trail.branchTaken.set(step.id, 'else');
  }
}

/** The trail of a live (or just finished) run */
export function trailFromRun(run: WorkflowRunView, steps: readonly Step[]): TrailState {
  const trail = emptyTrail(steps);
  for (const s of run.steps) trail.marks.set(s.stepId, MARK_OF[s.status]);
  const order = [...run.timeline].sort((a, b) => a.seq - b.seq);
  for (const entry of order) {
    if (!trail.visited.includes(entry.stepId)) trail.visited.push(entry.stepId);
    if (entry.outputs.check) {
      trail.checks.set(entry.stepId, {
        passed: entry.outputs.check.passed,
        exitCode: entry.outputs.check.exitCode,
      });
    }
    if (entry.outputs.loop) trail.laps.set(entry.stepId, entry.outputs.loop.count);
  }
  // A loop curled back when one of its body steps ran a later lap
  for (const { step } of flattenSteps(steps)) {
    if (step.kind !== 'loop') continue;
    const body = new Set(flattenSteps(step.body).map((f) => f.step.id));
    // Laps count from 1 (the first time through the body)
    if (order.some((e) => body.has(e.stepId) && e.lap > 1)) trail.looped.add(step.id);
  }
  trail.ended = run.status === 'done' ? 'done' : run.status === 'stopped' ? 'stopped' : null;
  trail.paused = run.status === 'paused';
  if (trail.ended !== null) {
    for (const [id, mark] of trail.marks) if (mark === 'waiting') trail.marks.set(id, 'skipped');
  }
  const flat = flattenSteps(steps);
  trail.current = run.currentStep !== null ? (flat[run.currentStep]?.step.id ?? null) : null;
  branchesFromMarks(steps, trail);
  return trail;
}

export function trailFromEvents(
  events: readonly RunEvent[],
  upTo: number,
  steps: readonly Step[],
): TrailState {
  const trail = emptyTrail(steps);
  const known = new Set(flattenSteps(steps).map((f) => f.step.id));
  const visit = (id: string): void => {
    if (!trail.visited.includes(id)) trail.visited.push(id);
  };
  for (const event of events.slice(0, Math.max(0, upTo))) {
    const id = event.stepId;
    const has = id !== null && known.has(id);
    switch (event.type) {
      case 'step_started':
      case 'turn_started':
        if (has) {
          trail.marks.set(id, 'running');
          trail.current = id;
          visit(id);
        }
        break;
      case 'step_finished': {
        if (!has) break;
        const status = String(event.data.status ?? 'done');
        trail.marks.set(
          id,
          status === 'failed' ? 'failed' : status === 'skipped' ? 'skipped' : 'done',
        );
        visit(id);
        break;
      }
      case 'check':
        if (has) {
          trail.checks.set(id, {
            passed: event.data.passed === true,
            exitCode: Number(event.data.exitCode ?? 0),
          });
        }
        break;
      case 'condition':
        if (has) {
          trail.marks.set(id, 'done');
          trail.branchTaken.set(id, event.data.result === true ? 'then' : 'else');
          trail.current = id;
          visit(id);
        }
        break;
      case 'loop_lap':
        if (has) {
          trail.laps.set(id, Number(event.data.lap ?? 0));
          if (event.data.done === false) trail.looped.add(id);
        }
        break;
      case 'gate_opened':
        if (has) {
          trail.marks.set(id, 'waiting_owner');
          trail.current = id;
          trail.paused = true;
          visit(id);
        }
        break;
      case 'gate_decided':
        if (has) {
          const decision = String(event.data.decision ?? '');
          trail.marks.set(
            id,
            decision === 'rejected' || decision === 'stopped' ? 'failed' : 'done',
          );
        }
        trail.paused = false;
        break;
      case 'notify':
        if (has) {
          trail.marks.set(id, 'done');
          visit(id);
        }
        break;
      case 'paused':
        trail.paused = true;
        break;
      case 'resumed':
        trail.paused = false;
        break;
      case 'run_finished':
        trail.ended = event.data.status === 'done' ? 'done' : 'stopped';
        trail.current = null;
        trail.paused = false;
        break;
      default:
        break;
    }
  }
  if (trail.ended !== null) {
    for (const [id, mark] of trail.marks) if (mark === 'waiting') trail.marks.set(id, 'skipped');
    for (const [id, mark] of trail.marks) if (mark === 'running') trail.marks.set(id, 'done');
  }
  branchesFromMarks(steps, trail);
  return trail;
}

export function takenEdges(edges: readonly BoardEdge[], trail: TrailState): Set<string> {
  const reached = new Set(trail.visited);
  const out = new Set<string>();
  for (const e of edges) {
    switch (e.kind) {
      case 'loop':
        if (e.owner !== undefined && trail.looped.has(e.owner)) out.add(e.id);
        break;
      case 'yes':
      case 'no':
        if (
          e.owner !== undefined &&
          trail.branchTaken.get(e.owner) === (e.kind === 'yes' ? 'then' : 'else')
        )
          out.add(e.id);
        break;
      case 'join':
        if (
          e.owner !== undefined &&
          e.branch !== undefined &&
          trail.branchTaken.get(e.owner) === e.branch &&
          (reached.has(e.fromId) || e.fromId.startsWith('slot:'))
        ) {
          out.add(e.id);
        }
        break;
      default: {
        const fromOk =
          e.fromId === 'trigger'
            ? trail.visited.length > 0
            : e.fromId.startsWith('join:')
              ? trail.branchTaken.has(e.fromId.slice('join:'.length))
              : reached.has(e.fromId);
        if (fromOk && reached.has(e.toId)) out.add(e.id);
      }
    }
  }
  return out;
}

export const lastVisited = (trail: TrailState): string | null =>
  trail.visited[trail.visited.length - 1] ?? null;

export function describeEvent(event: RunEvent, steps: readonly Step[]): string {
  const name =
    typeof event.data.name === 'string'
      ? event.data.name
      : (flattenSteps(steps).find((f) => f.step.id === event.stepId)?.step.name ?? 'step');
  switch (event.type) {
    case 'run_started':
      return event.data.kind === 'armed' ? 'A trigger started the run' : 'You started the run';
    case 'step_started':
      return `Started ${name}`;
    case 'step_finished':
      return `${name}: ${String(event.data.status ?? 'done')}`;
    case 'turn_started':
      return `${name}: an agent turn began`;
    case 'handoff':
      return `Folder from ${String(event.data.from ?? '')} to ${String(event.data.to ?? '')}`;
    case 'check':
      return `${name}: ${event.data.passed === true ? 'passed' : 'failed'} (exit ${String(event.data.exitCode ?? '?')})`;
    case 'condition':
      return `${name}: ${event.data.result === true ? 'it held' : 'it did not'}`;
    case 'loop_lap':
      return `${name}: lap ${String(event.data.lap ?? '?')}`;
    case 'gate_opened':
      return `${name}: waiting for you`;
    case 'gate_decided':
      return `You decided: ${String(event.data.decision ?? '')}`;
    case 'notify':
      return `${name}: told you`;
    case 'paused':
      return 'Paused';
    case 'resumed':
      return 'Resumed';
    case 'budget':
      return 'Out of turn budget';
    case 'guard':
      return 'A guard rule stepped in';
    case 'run_finished':
      return event.data.status === 'done' ? 'The run finished' : 'The run stopped';
  }
}
