// from recorded turns to the export model

import { compactTokens } from '../monitor';
import { formatSpan, outcomeText } from '../runGraph';
import { runExtras, summarizeRun, type RunTurn } from '../runRecord';
import { redactSecrets } from '../runSafe';
import { tokenTotal } from '../tokenStats';
import { allSteps, checkText, condenseTurn, decisionText } from './phases';
import { relativePath, relativeText, shortNames } from './paths';
import { clip } from './text';
import {
  DEFAULT_OPTIONS,
  PROMPT_CHARS,
  REPORT_PROMPT_CHARS,
  type Check,
  type ExportContext,
  type ExportModel,
  type ExportOptions,
  type Handoff,
  type Lane,
  type Totals,
  type TurnModel,
} from './types';

export const MAX_EXPORT_TURNS = 100;

const HEX = /^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i;
// Only a plain hex colour is ever written into a file (the colour comes from the agent's settings).
export const safeColor = (value: string | undefined): string | undefined =>
  value !== undefined && HEX.test(value) ? value : undefined;

function turnModel(
  turn: RunTurn,
  index: number,
  ctx: ExportContext,
  options: ExportOptions,
): TurnModel {
  const root = (turn.roomId ? ctx.roots?.[turn.roomId] : undefined) ?? ctx.projectRoot ?? null;
  const sum = summarizeRun(turn, ctx.now);
  const extra = runExtras(turn);
  const text = (value: string, max: number): string =>
    clip(redactSecrets(relativeText(value, root)), max);
  const raw = turn.prompt.trim() === '' ? turn.title : turn.prompt;
  const tokens = turn.usage ? tokenTotal(turn.usage) : undefined;
  const checks: Check[] = [];
  const decisions: string[] = [];
  for (const step of allSteps(turn)) {
    const check = checkText(step, root);
    if (check) checks.push(check);
    const decision = decisionText(step, root);
    if (decision) decisions.push(decision);
  }
  const changed: string[] = [];
  for (const file of turn.files) {
    const rel = clip(redactSecrets(relativePath(file, root)), 200);
    if (rel !== '' && !changed.includes(rel)) changed.push(rel);
  }
  const replies = turn.steps.filter((s) => s.type === 'message' && s.parent === undefined);
  const lastReply = replies.at(-1)?.label;
  const result = [
    outcomeText(turn.outcome),
    formatSpan(sum.durationMs),
    tokens !== undefined && tokens > 0 ? `${compactTokens(tokens)} tokens` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const color = safeColor(ctx.colors?.[turn.agentId]);
  const failure = extra.error ? text(extra.error, 140) : undefined;
  return {
    key: String(index),
    agentId: turn.agentId,
    agentName: clip(turn.agentName, 60),
    ...(color ? { color } : {}),
    roomId: turn.roomId,
    terminal: turn.terminal,
    startedAt: turn.startedAt,
    ...(turn.endedAt !== undefined ? { endedAt: turn.endedAt } : {}),
    durationMs: sum.durationMs,
    outcome: turn.outcome,
    outcomeText: outcomeText(turn.outcome),
    prompt: text(raw, PROMPT_CHARS),
    asked: text(raw, REPORT_PROMPT_CHARS),
    result,
    phases: condenseTurn(turn, root),
    changed,
    checks,
    decisions,
    ...(tokens !== undefined && tokens > 0 ? { tokens } : {}),
    ...(turn.usage ? { usage: turn.usage } : {}),
    ...(turn.model ? { model: clip(turn.model, 60) } : {}),
    ...(options.includeReplies && lastReply ? { reply: text(lastReply, 140) } : {}),
    ...(failure && turn.outcome !== 'done' ? { failure } : {}),
    dropped: turn.dropped,
    steps: sum.toolCount,
  };
}

// Hand-offs the files show: a turn of one agent changed a file that a later turn of ANOTHER agent
// read
export function inferHandoffs(turns: readonly TurnModel[], limit = 12): Handoff[] {
  const out: Handoff[] = [];
  for (let j = 0; j < turns.length && out.length < limit; j++) {
    const to = turns[j] as TurnModel;
    const byFrom = new Map<number, { files: string[]; toPhase: number }>();
    to.phases.forEach((phase, pj) => {
      for (const file of phase.reads) {
        // the latest earlier turn of another agent that changed it and was over before this one
        // began
        for (let i = j - 1; i >= 0; i--) {
          const from = turns[i] as TurnModel;
          if (from.agentId === to.agentId) continue;
          if ((from.endedAt ?? from.startedAt + from.durationMs) > to.startedAt) continue;
          if (!from.changed.includes(file)) continue;
          const hit = byFrom.get(i) ?? { files: [], toPhase: pj };
          if (!hit.files.includes(file)) hit.files.push(file);
          byFrom.set(i, hit);
          break;
        }
      }
    });
    for (const [i, hit] of byFrom) {
      if (out.length >= limit) break;
      const from = turns[i] as TurnModel;
      const fromPhase = from.phases.findIndex((p) => hit.files.some((f) => p.writes.includes(f)));
      out.push({
        fromTurn: i,
        fromPhase: fromPhase >= 0 ? fromPhase : null,
        toTurn: j,
        toPhase: hit.toPhase,
        files: shortNames(hit.files).slice(0, 3),
      });
    }
  }
  return out;
}

function lanesOf(turns: readonly TurnModel[]): Lane[] {
  const lanes = new Map<string, Lane>();
  turns.forEach((t, i) => {
    const lane = lanes.get(t.agentId) ?? {
      agentId: t.agentId,
      agentName: t.agentName,
      ...(t.color ? { color: t.color } : {}),
      turns: [],
    };
    lane.turns.push(i);
    lanes.set(t.agentId, lane);
  });
  return [...lanes.values()];
}

function totalsOf(turns: readonly TurnModel[]): Totals {
  const files = new Set<string>();
  let tokens = 0;
  let measured = 0;
  let durationMs = 0;
  let testRuns = 0;
  let failedTestRuns = 0;
  let failedTurns = 0;
  let decisions = 0;
  for (const t of turns) {
    for (const f of t.changed) files.add(f);
    durationMs += t.durationMs;
    if (t.tokens !== undefined) {
      tokens += t.tokens;
      measured += 1;
    }
    testRuns += t.checks.length;
    failedTestRuns += t.checks.filter((c) => !c.ok).length;
    if (t.outcome === 'error' || t.outcome === 'interrupted') failedTurns += 1;
    decisions += t.decisions.length;
  }
  return {
    turns: turns.length,
    durationMs,
    tokens,
    measured,
    files: files.size,
    testRuns,
    failedTestRuns,
    failedTurns,
    decisions,
  };
}

export function buildExport(
  recorded: readonly RunTurn[],
  ctx: ExportContext,
  options: ExportOptions = DEFAULT_OPTIONS,
): ExportModel {
  const ordered = [...recorded]
    .sort((a, b) => a.startedAt - b.startedAt || a.turnId.localeCompare(b.turnId))
    .slice(-MAX_EXPORT_TURNS);
  const turns = ordered.map((turn, i) => turnModel(turn, i, ctx, options));
  const lanes = lanesOf(turns);
  return {
    name: clip(redactSecrets(ctx.name), 80) || 'History',
    scope: ctx.scope,
    rangeLabel: clip(ctx.rangeLabel, 60),
    turns,
    lanes,
    handoffs: lanes.length > 1 ? inferHandoffs(turns) : [],
    totals: totalsOf(turns),
    generatedAt: ctx.now,
    omitted: Math.max(0, (ctx.omitted ?? 0) + (recorded.length - ordered.length)),
    includeReplies: options.includeReplies,
  };
}
