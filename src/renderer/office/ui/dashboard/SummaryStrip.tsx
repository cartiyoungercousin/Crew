import type { VisualState } from '@shared/agent';
import { StateBadge } from '../../../shared/theme/StateBadge';
import { signed } from '../../../shared/beans/format';
import { bucketDetail, bucketText } from '@shared/tokenStats';
import { tip } from '../../../shared/theme/TooltipHost';
import { isProMode } from '../../../shared/uiModeBoot';
import type { DashboardData } from './useDashboard';

function Stat({
  label,
  value,
  visual,
  hint,
  tone,
}: {
  label: string;
  value: string;
  visual?: VisualState;
  hint?: string;
  tone?: 'warn' | 'dim';
}) {
  return (
    <div className="dash-stat" data-tone={tone} {...(hint ? tip(hint) : {})}>
      <dt>
        {visual && <StateBadge visual={visual} />}
        {label}
      </dt>
      <dd>{value}</dd>
    </div>
  );
}

const countText = (c: { count: number; atLeast: boolean }): string =>
  `${c.atLeast ? '≥ ' : ''}${c.count}`;

export function SummaryStrip({
  data,
  needsListed = false,
}: {
  data: DashboardData;
  needsListed?: boolean;
}) {
  const { summary, answered, beansToday, tokens } = data;
  const { today, week } = tokens.stats.all;
  const weekText = bucketText(week);
  return (
    <dl className="dash-stats" aria-label="Activity summary">
      <Stat label="Working" value={String(summary.working)} visual="editing" />
      {!needsListed && (
        <>
          <Stat
            label="Waiting for you"
            value={String(summary.waiting)}
            visual="needs_approval"
            tone={summary.waiting > 0 ? 'warn' : undefined}
          />
          {summary.errors > 0 && (
            <Stat label="Errors" value={String(summary.errors)} visual="error" />
          )}
        </>
      )}
      <Stat label="Idle" value={String(summary.resting)} visual="idle" />
      <span className="dash-stats-sep" aria-hidden="true" />
      <Stat
        label="Approvals answered today"
        value={countText(answered)}
        hint="Requests you allowed or denied today, from the timeline"
      />
      <Stat label="Reviews waiting" value={String(summary.reviewsWaiting)} />
      <Stat
        label="Tokens today"
        value={bucketText(today)}
        tone={today.measured === 0 ? 'dim' : undefined}
        hint={`${bucketDetail(today)}. Added up from what each turn reported; terminal sessions (Claude Code, Codex, Gemini) are read from their session files.`}
      />
      <Stat
        label="Tokens, 7 days"
        value={tokens.mayBeCut && weekText !== '—' ? `≥ ${weekText}` : weekText}
        tone={week.measured === 0 ? 'dim' : undefined}
        hint={`${bucketDetail(week)}${tokens.mayBeCut ? '. The history keeps 400 turns, so the oldest may be missing.' : ''}`}
      />
      {beansToday !== null && !isProMode() && (
        <Stat
          label="Beans earned today"
          value={signed(beansToday)}
          hint="From finished work today"
        />
      )}
    </dl>
  );
}
