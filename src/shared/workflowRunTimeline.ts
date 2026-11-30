// The run view's numbers (Workflows v2, A4)

import type { WorkflowRunView, WorkflowStepStatus, WorkflowTimelineEntry } from './workflow';

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0 s';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${String(s % 60).padStart(2, '0')} s`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

export interface TimelineRow {
  seq: number;
  stepId: string;
  name: string;
  kind: WorkflowTimelineEntry['kind'];
  lap: number;
  status: WorkflowStepStatus;
  agentId: string;
  startedAt: number | null;
  durationMs: number | null;
  turns: number;
  facts: string[];
  reply: string | null;
  checkTail: string | null;
  files: string[];
  error: string | null;
}

// the step timeline of a run: start, duration, turns used and outputs, oldest first.
export function timelineRows(run: Pick<WorkflowRunView, 'timeline'>, now: number): TimelineRow[] {
  return [...run.timeline]
    .sort((a, b) => a.seq - b.seq)
    .map((e) => {
      const out = e.outputs;
      const facts: string[] = [];
      if (out.check) {
        facts.push(`check ${out.check.passed ? 'passed' : 'failed'} (exit ${out.check.exitCode})`);
      }
      if (out.filesChanged) {
        facts.push(
          `${out.filesChanged.length} ${out.filesChanged.length === 1 ? 'file' : 'files'}`,
        );
      }
      if (out.diffStat) facts.push(`+${out.diffStat.added} -${out.diffStat.removed}`);
      if (out.gate) facts.push(`you decided: ${out.gate.decision.replace(/_/g, ' ')}`);
      if (out.picked) facts.push(`picked ${out.picked.agent}`);
      if (out.loop) facts.push(`${out.loop.count} ${out.loop.count === 1 ? 'lap' : 'laps'}`);
      return {
        seq: e.seq,
        stepId: e.stepId,
        name: e.name,
        kind: e.kind,
        lap: e.lap,
        status: e.status,
        agentId: e.agentId,
        startedAt: e.startedAt,
        durationMs: e.startedAt === null ? null : Math.max(0, (e.finishedAt ?? now) - e.startedAt),
        turns: e.turns,
        facts,
        reply: out.reply !== undefined && out.reply !== '' ? out.reply : null,
        checkTail: out.check?.tail ? out.check.tail : null,
        files: out.filesChanged ?? [],
        error: e.error ?? null,
      };
    });
}

export interface BudgetBar {
  used: number;
  /** The most turns the path can use */
  worst: number;
  /** the ticket budget of the run (what it may use before it parks) */
  budget: number;
  usedFraction: number;
  worstFraction: number;
  low: boolean;
}

export function budgetBar(
  run: Pick<WorkflowRunView, 'turnsUsed' | 'worstCaseTurns' | 'turnBudget'>,
): BudgetBar {
  const scale = Math.max(run.turnBudget, run.worstCaseTurns, run.turnsUsed, 1);
  return {
    used: run.turnsUsed,
    worst: run.worstCaseTurns,
    budget: run.turnBudget,
    usedFraction: Math.min(1, run.turnsUsed / scale),
    worstFraction: Math.min(1, run.worstCaseTurns / scale),
    low: run.turnBudget > 0 && run.turnsUsed / run.turnBudget >= 0.8,
  };
}

export interface ReviewFacts {
  agentId: string;
  stepName: string;
  files: string[];
  added: number;
  removed: number;
  check: { passed: boolean; exitCode: number } | null;
}

export function reviewFacts(run: Pick<WorkflowRunView, 'timeline'>): ReviewFacts | null {
  const entries = [...run.timeline].sort((a, b) => b.seq - a.seq);
  const agent = entries.find((e) => e.kind === 'agent' || e.kind === 'fanout');
  const check = entries.find((e) => e.outputs.check !== undefined);
  if (!agent && !check) return null;
  return {
    agentId: agent?.agentId ?? '',
    stepName: agent?.name ?? check?.name ?? '',
    files: agent?.outputs.filesChanged ?? [],
    added: agent?.outputs.diffStat?.added ?? 0,
    removed: agent?.outputs.diffStat?.removed ?? 0,
    check: check?.outputs.check
      ? { passed: check.outputs.check.passed, exitCode: check.outputs.check.exitCode }
      : null,
  };
}
