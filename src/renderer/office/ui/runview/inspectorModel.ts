// What the inspector says about the node you picked, as plain rows

import type { FlowIcon, FlowNode, RunFlow } from '@shared/runGraph';
import { formatOffset, formatSpan, outcomeText } from '@shared/runGraph';
import { stepDuration, stepFailed, stepWait, summarizeRun, type RunStep } from '@shared/runRecord';

export type Tone = 'good' | 'bad' | 'warn' | 'neutral' | 'running';

export interface InspectorRow {
  label: string;
  value: string;
  mono?: boolean;
  tone?: Tone;
}

export interface InspectorItem {
  stepId: string;
  label: string;
  meta: string;
  tone: Tone;
}

export type InspectorAction =
  | { kind: 'chat'; label: string; which: 'user' | 'assistant'; nth: number }
  | { kind: 'diff'; label: string; path: string }
  | { kind: 'review'; label: string }
  | { kind: 'expand'; label: string; groupId: string; open: boolean };

export interface InspectorModel {
  heading: string;
  icon: FlowIcon;
  tone: Tone;
  // One line: "Done", "Failed", "Waiting for you"...
  status: string;
  rows: InspectorRow[];
  paragraph?: { label: string; text: string };
  list?: { title: string; items: InspectorItem[]; more: number };
  files?: { title: string; paths: string[]; more: number };
  actions: InspectorAction[];
  reply?: { agentId: string; turnId: string };
}

export interface InspectContext {
  agentName: string;
  // The turn has a saved copy to compare against (a review item exists for it).
  hasReview: boolean;
  // Which collapsed runs are open.
  expanded: ReadonlySet<string>;
  clock: (ts: number) => string;
}

const LIST_LIMIT = 12;
const FILE_LIMIT = 12;

const toneOfStep = (s: RunStep): Tone => {
  if (s.denied || s.blocked !== undefined) return 'warn';
  if (stepFailed(s)) return 'bad';
  if (s.end === undefined && s.helper?.end === undefined && s.type === 'tool') return 'running';
  return 'good';
};

const metaOfStep = (s: RunStep): string => {
  const d = stepDuration(s);
  const bits: string[] = [];
  if (s.denied) bits.push('denied');
  else if (s.blocked !== undefined) bits.push('blocked');
  else if (stepFailed(s)) bits.push('failed');
  if (d !== undefined) bits.push(formatSpan(d));
  return bits.join(' · ');
};

const DECISION = {
  allow_once: 'You allowed it',
  always_allow: 'You always allowed it',
  deny: 'You denied it',
} as const;

const nthAssistant = (flow: RunFlow, stepId: string): number => {
  let n = 0;
  for (const s of flow.turn.steps) {
    if (s.type !== 'message' || s.parent !== undefined) continue;
    if (s.id === stepId) return n;
    n += 1;
  }
  return Math.max(0, n - 1);
};

function timingRows(flow: RunFlow, step: RunStep, ctx: InspectContext): InspectorRow[] {
  const rows: InspectorRow[] = [];
  const began = step.began ?? step.at;
  rows.push({
    label: 'Started',
    value: `${ctx.clock(began)} · ${formatOffset(Math.max(0, began - flow.turn.startedAt))} into the turn`,
  });
  const d = stepDuration(step);
  if (d !== undefined) rows.push({ label: 'Took', value: formatSpan(d) });
  return rows;
}

function approvalRows(step: RunStep, ctx: InspectContext): InspectorRow[] {
  const ask = step.ask;
  if (!ask) return [];
  const rows: InspectorRow[] = [{ label: 'Asked you', value: ctx.clock(ask.at) }];
  if (ask.danger) rows.push({ label: 'Flagged', value: ask.danger, tone: 'warn' });
  if (ask.decision === undefined) {
    rows.push({ label: 'Answer', value: 'Not answered', tone: 'warn' });
  } else {
    const waited = stepWait(step);
    rows.push({
      label: 'Answer',
      value: `${DECISION[ask.decision]}${waited !== undefined ? `, after ${formatSpan(waited)}` : ''}`,
      tone: ask.decision === 'deny' ? 'warn' : 'neutral',
    });
  }
  return rows;
}

function resultRows(step: RunStep): InspectorRow[] {
  const rows: InspectorRow[] = [];
  const f = step.facts;
  if (f?.tests) {
    rows.push({
      label: 'Tests',
      value: f.tests === 'passed' ? 'Passed' : 'Failed',
      tone: f.tests === 'passed' ? 'good' : 'bad',
    });
  }
  if (f?.exit !== undefined) rows.push({ label: 'Exit code', value: String(f.exit), tone: 'bad' });
  if (f?.lines !== undefined) {
    rows.push({
      label: step.tool === 'Read' ? 'File length' : 'Output',
      value: `${f.more ? 'at least ' : ''}${f.lines} ${f.lines === 1 ? 'line' : 'lines'}`,
    });
  }
  if (step.error) rows.push({ label: 'Error', value: step.error, mono: true, tone: 'bad' });
  return rows;
}

export function inspectNode(flow: RunFlow, node: FlowNode, ctx: InspectContext): InspectorModel {
  const turn = flow.turn;
  const step = node.stepId !== undefined ? flow.steps.get(node.stepId) : undefined;
  const actions: InspectorAction[] = [];
  const base = { heading: node.title, icon: node.icon, actions } as const;

  switch (node.kind) {
    case 'prompt': {
      actions.push({ kind: 'chat', label: 'Jump to your message', which: 'user', nth: 0 });
      return {
        ...base,
        heading: 'You asked',
        tone: 'neutral',
        status: ctx.agentName,
        rows: [
          { label: 'Started', value: ctx.clock(turn.startedAt) },
          ...(turn.terminal ? [{ label: 'Where', value: 'A terminal session (read only)' }] : []),
          ...(turn.model ? [{ label: 'Model', value: turn.model }] : []),
        ],
        paragraph: { label: 'Your words', text: turn.prompt || turn.title },
      };
    }
    case 'end': {
      const sum = summarizeRun(turn, flow.end.at);
      const rows: InspectorRow[] = [
        { label: 'Outcome', value: outcomeText(turn.outcome), tone: toneOfOutcome(turn.outcome) },
        { label: 'Took', value: formatSpan(sum.durationMs) },
        {
          label: 'Steps',
          value: `${sum.toolCount}${sum.helperCount > 0 ? ` (${sum.helperCount} helper${sum.helperCount === 1 ? '' : 's'})` : ''}`,
        },
      ];
      if (sum.failedCount > 0)
        rows.push({ label: 'Failed steps', value: String(sum.failedCount), tone: 'bad' });
      if (turn.usage) {
        const u = turn.usage;
        rows.push({
          label: 'Tokens',
          value: `${compact(u.input + u.cacheWrite)} new in · ${compact(u.cacheRead)} cached · ${compact(u.output)} out`,
        });
      }
      if (turn.dropped > 0)
        rows.push({ label: 'Not shown', value: `${turn.dropped} later steps beyond the limit` });
      const files = turn.files;
      if (ctx.hasReview) actions.push({ kind: 'review', label: 'Open in the Review desk' });
      return {
        ...base,
        heading: outcomeText(turn.outcome),
        tone: toneOfOutcome(turn.outcome),
        status: formatSpan(sum.durationMs),
        rows,
        ...(files.length > 0
          ? {
              files: {
                title: files.length === 1 ? '1 file changed' : `${files.length} files changed`,
                paths: files.slice(0, FILE_LIMIT),
                more: Math.max(0, files.length - FILE_LIMIT),
              },
            }
          : {}),
      };
    }
    case 'message': {
      actions.push({
        kind: 'chat',
        label: 'Jump to this reply in the chat',
        which: 'assistant',
        nth: step ? nthAssistant(flow, step.id) : 0,
      });
      return {
        ...base,
        heading: node.final ? 'Final reply' : 'Reply',
        tone: 'neutral',
        status: ctx.clock(step?.at ?? node.at),
        rows: [
          {
            label: 'Said at',
            value: `${ctx.clock(node.at)} · ${formatOffset(Math.max(0, node.at - turn.startedAt))} into the turn`,
          },
          ...(step?.chars !== undefined
            ? [{ label: 'Length', value: `${step.chars} characters` }]
            : []),
        ],
        paragraph: { label: 'Starts with', text: step?.label ?? node.detail },
        ...(node.final ? { reply: { agentId: turn.agentId, turnId: turn.turnId } } : {}),
      };
    }
    case 'mark': {
      return {
        ...base,
        heading: node.title,
        tone: node.status === 'failed' ? 'bad' : 'neutral',
        status: ctx.clock(node.at),
        rows: [
          {
            label: 'When',
            value: `${ctx.clock(node.at)} · ${formatOffset(Math.max(0, node.at - turn.startedAt))} into the turn`,
          },
        ],
      };
    }
    case 'group': {
      const members = (node.members ?? [])
        .map((id) => flow.steps.get(id))
        .filter((s): s is RunStep => s !== undefined);
      const total = members.reduce((n, s) => n + (stepDuration(s) ?? 0), 0);
      const open = ctx.expanded.has(node.id);
      actions.push({
        kind: 'expand',
        label: open ? 'Fold these steps up' : 'Show each step',
        groupId: node.id,
        open,
      });
      return {
        ...base,
        heading: node.title,
        tone: node.status === 'failed' ? 'bad' : 'good',
        status: `${members.length} steps`,
        rows: [
          { label: 'Steps', value: String(members.length) },
          { label: 'Took', value: formatSpan(total) },
          {
            label: 'Started',
            value: `${ctx.clock(node.at)} · ${formatOffset(Math.max(0, node.at - turn.startedAt))} into the turn`,
          },
        ],
        list: {
          title: 'Steps in this run',
          items: members.slice(0, LIST_LIMIT).map((s) => ({
            stepId: s.id,
            label: s.label,
            meta: metaOfStep(s),
            tone: toneOfStep(s),
          })),
          more: Math.max(0, members.length - LIST_LIMIT),
        },
      };
    }
    case 'approval': {
      if (!step) return { ...base, tone: 'neutral', status: '', rows: [] };
      const waited = stepWait(step);
      return {
        ...base,
        heading: 'Asked you first',
        tone:
          step.ask?.decision === undefined
            ? 'warn'
            : step.ask.decision === 'deny'
              ? 'warn'
              : 'neutral',
        status: step.ask?.decision === undefined ? 'Waiting for you' : DECISION[step.ask.decision],
        rows: [
          { label: 'Wanted to', value: step.label },
          ...(step.input ? [{ label: 'Input', value: step.input, mono: true }] : []),
          ...approvalRows(step, ctx),
          ...(waited !== undefined ? [{ label: 'Waited', value: formatSpan(waited) }] : []),
        ],
      };
    }
    default:
      break;
  }

  // a tool or a helper
  if (!step) return { ...base, tone: 'neutral', status: '', rows: [] };
  const failed = stepFailed(step);
  const kids = flow.turn.steps.filter((s) => s.parent === step.id);
  const rows: InspectorRow[] = [{ label: 'Tool', value: step.tool ?? 'Unknown' }];
  if (step.input)
    rows.push({
      label: step.kind === 'subagent' ? 'Task' : 'Input',
      value: step.input,
      mono: step.kind !== 'subagent',
    });
  if (step.denied) rows.push({ label: 'Result', value: 'It never ran: you said no', tone: 'warn' });
  else if (step.blocked !== undefined) {
    rows.push({ label: 'Result', value: 'It never ran: a guard rule stopped it', tone: 'warn' });
    rows.push({ label: 'Rule said', value: step.blocked });
  } else if (node.status === 'cut')
    rows.push({ label: 'Result', value: 'Never reported back', tone: 'warn' });
  else if (node.status === 'running')
    rows.push({ label: 'Result', value: 'Still running', tone: 'running' });
  else if (node.status === 'waiting')
    rows.push({ label: 'Result', value: 'Waiting for your answer', tone: 'warn' });
  else
    rows.push({
      label: 'Result',
      value: failed ? 'Failed' : 'Done',
      tone: failed ? 'bad' : 'good',
    });
  rows.push(...resultRows(step));
  if (step.kind === 'subagent' && step.helper?.ok === false && step.ok !== false) {
    rows.push({ label: 'Helper', value: 'Reported a failure', tone: 'bad' });
  }
  rows.push(...timingRows(flow, step, ctx));
  rows.push(...approvalRows(step, ctx));
  const parent = step.parent !== undefined ? flow.steps.get(step.parent) : undefined;
  if (parent) rows.push({ label: 'Inside', value: parent.label });

  // an edit links to the changes the turn saved
  const file = step.kind === 'edit' ? step.input : undefined;
  if (file) {
    if (ctx.hasReview) actions.push({ kind: 'diff', label: 'See what changed', path: file });
  }

  const model: InspectorModel = {
    ...base,
    heading: step.label,
    tone:
      node.status === 'failed'
        ? 'bad'
        : node.status === 'running'
          ? 'running'
          : node.status === 'ok'
            ? 'good'
            : 'warn',
    status: node.detail || (failed ? 'Failed' : 'Done'),
    rows,
    actions,
  };
  if (kids.length > 0) {
    model.list = {
      title: 'Inside this helper',
      items: kids
        .slice(0, LIST_LIMIT)
        .map((s) => ({ stepId: s.id, label: s.label, meta: metaOfStep(s), tone: toneOfStep(s) })),
      more: Math.max(0, kids.length - LIST_LIMIT),
    };
  }
  return model;
}

function toneOfOutcome(outcome: RunFlow['turn']['outcome']): Tone {
  switch (outcome) {
    case 'done':
      return 'good';
    case 'error':
      return 'bad';
    case 'running':
      return 'running';
    default:
      return 'warn';
  }
}

export function compact(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(Math.round(n / 100) / 10).toFixed(1).replace(/\.0$/, '')}k`;
  return `${(Math.round(n / 100_000) / 10).toFixed(1).replace(/\.0$/, '')}M`;
}
