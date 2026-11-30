import { compactTokens } from '../monitor';
import { formatSpan } from '../runGraph';
import { clockLabel, countOf, dateRange, dayKey, dayLabel, stamp } from './format';
import { fitMermaid } from './mermaid';
import { codeSpan, mdText } from './text';
import type { ExportModel, Phase, TurnModel } from './types';

const FILE_LIST = 12;

function phaseLine(p: Phase, indent: string): string[] {
  const time = p.ms !== undefined && p.ms >= 5000 ? ` (${formatSpan(p.ms)})` : '';
  const detail = p.detail ? ` — ${mdText(p.detail)}` : '';
  const lines = [`${indent}- ${mdText(p.title)}${time}${detail}`];
  for (const child of p.children ?? []) lines.push(...phaseLine(child, `${indent}  `));
  return lines;
}

function fileList(files: readonly string[]): string {
  const shown = files.slice(0, FILE_LIST).map(codeSpan).join(', ');
  const more = files.length - FILE_LIST;
  return more > 0 ? `${shown} (+${more} more)` : shown;
}

export function totalsTable(model: ExportModel): string[] {
  const t = model.totals;
  const tokens =
    t.measured === 0
      ? '—'
      : `${compactTokens(t.tokens)}${t.measured < t.turns ? ` (${t.measured} of ${t.turns} turns reported)` : ''}`;
  const tests =
    t.testRuns === 0
      ? '—'
      : `${countOf(t.testRuns, 'run', 'runs')}${t.failedTestRuns > 0 ? `, ${t.failedTestRuns} failed` : ', all passed'}`;
  return [
    '| Turns | Time | Tokens | Files changed | Test runs | Your decisions |',
    '| ---: | ---: | ---: | ---: | --- | ---: |',
    `| ${t.turns} | ${formatSpan(t.durationMs) || '0 s'} | ${tokens} | ${t.files} | ${tests} | ${t.decisions} |`,
  ];
}

function turnBlock(t: TurnModel, heading: string): string[] {
  const who = `${mdText(t.agentName)}${t.terminal ? ' (terminal session)' : ''}`;
  const lines: string[] = [`${heading} ${clockLabel(t.startedAt)} · ${who}`, ''];
  lines.push(`**Asked:** ${mdText(t.asked)}`, '');
  if (t.phases.length > 0) {
    lines.push('**Did:**', '');
    for (const p of t.phases) lines.push(...phaseLine(p, ''));
    lines.push('');
  }
  if (t.changed.length > 0) lines.push(`**Changed:** ${fileList(t.changed)}`, '');
  if (t.checks.length > 0)
    lines.push(`**Checks:** ${t.checks.map((c) => mdText(c.text)).join(' · ')}`, '');
  if (t.decisions.length > 0)
    lines.push(`**Decisions:** ${t.decisions.map((d) => mdText(d)).join('; ')}`, '');
  if (t.reply) lines.push(`**Reply (preview):** ${mdText(t.reply)}`, '');
  lines.push(`**Result:** ${mdText(t.result)}`, '');
  if (t.failure) lines.push(`**Problem:** ${mdText(t.failure)}`, '');
  return lines;
}

export interface MarkdownOptions {
  flowchart?: boolean;
}

export function toMarkdown(model: ExportModel, options: MarkdownOptions = {}): string {
  const out: string[] = [];
  const kind = model.scope === 'turn' ? 'run' : 'history';
  out.push(`# Crew ${kind}: ${mdText(model.name)}`, '');
  const first = model.turns[0];
  const last = model.turns.at(-1);
  const span =
    first && last ? dateRange(first.startedAt, last.endedAt ?? last.startedAt) : 'no turns';
  out.push(`${mdText(model.rangeLabel)} · ${span} · made ${stamp(model.generatedAt)} by Crew`, '');
  if (model.omitted > 0)
    out.push(
      `> ${countOf(model.omitted, 'older turn is', 'older turns are')} not included: an export holds the newest 100.`,
      '',
    );
  if (model.turns.length === 0) {
    out.push('Nothing was recorded for this range.', '');
    return `${out.join('\n').trimEnd()}\n`;
  }
  out.push(...totalsTable(model), '');

  if (options.flowchart !== false) {
    const fit = fitMermaid(model);
    out.push('## Flowchart', '', '```mermaid', fit.text.trimEnd(), '```', '');
    if (fit.shownTurns < model.turns.length)
      out.push(
        `_The flowchart shows the first ${fit.shownTurns} of ${model.turns.length} turns (a diagram has a size limit). The report below has all of them._`,
        '',
      );
  }

  if (model.scope === 'turn') {
    out.push('## The turn', '');
    for (const t of model.turns) out.push(...turnBlock(t, '###'));
  } else {
    let day = '';
    for (const t of model.turns) {
      const key = dayKey(t.startedAt);
      if (key !== day) {
        day = key;
        out.push(`## ${dayLabel(t.startedAt)}`, '');
      }
      out.push(...turnBlock(t, '###'));
    }
  }

  out.push(
    '---',
    '',
    model.includeReplies
      ? '_Made by Crew from what it recorded: the prompts, the steps taken, file names, test results and short reply previews. No file contents. Nothing here was summarised or rewritten by an AI._'
      : '_Made by Crew from what it recorded: the prompts, the steps taken, file names and test results. No file contents and no replies. Nothing here was summarised or rewritten by an AI._',
  );
  return `${out.join('\n').trimEnd()}\n`;
}
