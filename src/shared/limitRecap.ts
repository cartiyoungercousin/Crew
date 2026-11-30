// The away recap's line for a "Continue when the limit resets" that ran while the user was away

import type { AwayRecap, RecapLine } from './awayRecap';
import { RECAP_MAX_LINES, awayLabel } from './awayRecap';
import { compactTokens } from './monitor';
import type { LimitResumeFact } from './queue/model';
import type { TurnSummary } from './runRecord';
import { tokenTotal } from './tokenStats';

export interface ResumeAgent {
  id: string;
  name: string;
  color: string | null;
}

export function resumeText(
  name: string,
  outcome: LimitResumeFact['outcome'],
  used: number | null,
): string {
  const parts = ['resumed after the limit reset'];
  if (outcome !== null && outcome !== 'done')
    parts.push(outcome === 'stopped' ? 'stopped' : 'failed');
  if (used !== null && used > 0) parts.push(`used ${compactTokens(used)} tokens`);
  return `${name}: ${parts.join(' · ')}`;
}

// One line per limit continue whose turn ENDED inside the window (from, to]
export function resumeLines(
  facts: readonly LimitResumeFact[],
  turns: readonly TurnSummary[],
  agents: readonly ResumeAgent[],
  from: number,
  to: number,
): RecapLine[] {
  const out: RecapLine[] = [];
  for (const fact of facts) {
    if (fact.endedAt === null || fact.endedAt <= from || fact.endedAt > to) continue;
    const who = agents.find((a) => a.id === fact.agentId);
    if (!who) continue;
    const turn = turns.find((t) => t.agentId === fact.agentId && t.turnId === fact.turnId);
    const usage = turn?.extra?.usage;
    const used = usage ? tokenTotal(usage) : null;
    out.push({
      key: `resume:${fact.agentId}:${fact.itemId}`,
      agentId: fact.agentId,
      agentName: who.name,
      color: who.color,
      kind: fact.outcome === null || fact.outcome === 'done' ? 'done' : 'failed',
      text: resumeText(who.name, fact.outcome, used),
      target: { kind: 'run', agentId: fact.agentId, turnId: fact.turnId },
    });
  }
  return out;
}

export function withResumeLines(
  recap: AwayRecap | null,
  extra: readonly RecapLine[],
  from: number,
  to: number,
): AwayRecap | null {
  if (extra.length === 0) return recap;
  const base: AwayRecap = recap ?? {
    from,
    to,
    awayMs: Math.max(0, to - from),
    heading: `While you were away (${awayLabel(Math.max(0, to - from))})`,
    lines: [],
    more: 0,
  };
  const room = Math.max(0, RECAP_MAX_LINES - base.lines.length);
  const shown = extra.slice(0, room);
  return {
    ...base,
    lines: [...base.lines, ...shown],
    more: base.more + (extra.length - shown.length),
  };
}
