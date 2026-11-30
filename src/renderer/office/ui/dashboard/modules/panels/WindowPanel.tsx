// Usage window: the plan windows of five hours as Crew's own agents line up against them

import { memo, useMemo } from 'react';
import { usageWindowStats } from '@shared/dashModules/metrics';
import { clockText, paceText } from '@shared/dashModules/metricText';
import { tokenText } from '@shared/dashModules/format';
import { durationText } from '@shared/updateBoard';
import { LimitContinueChoices } from '../../../queue/QueueOptions';
import { BarChart, type BarCategory, type BarSeries } from '../charts/BarChart';
import { ChartLegend } from '../charts/ChartParts';
import { useSlowNow } from '../clock';
import { useUsageLive } from '../data/live';
import { useModuleTurns } from '../data/turns';
import { dayTitle } from '../modulesText';
import { Panel, PanelEmpty, Stat, type PanelLayout } from '../Panel';

const SERIES: readonly BarSeries[] = [
  { key: 'tokens', label: 'Tokens in the window', fill: '1' },
  { key: 'limit', label: 'Window that hit the limit', fill: 'fail', hatch: true },
];

const INFO =
  "Windows of five hours, opened by the first turn after the last one ended (rounded down to the hour). Tokens are what your agents in Crew reported at the end of each turn, counted in the window the turn started in. The plan's own meter, other devices and turns still running are not visible here, so the end time and the pace are estimates. A limit event is the one thing the plan itself reported.";

export const WindowPanel = memo(function WindowPanel(layout: PanelLayout) {
  const { turns, loaded } = useModuleTurns();
  const now = useSlowNow();
  const live = useUsageLive();
  const w = useMemo(() => usageWindowStats(turns, now), [turns, now]);
  const a = w.active;

  const categories: BarCategory[] = w.recent.map((b) => ({
    label: `${dayTitle(b.start).slice(0, 2)} ${clockText(b.start).slice(0, 2)}`,
    title: `${dayTitle(b.start)}, ${clockText(b.start)} to ${clockText(b.end)}`,
    values: [
      b.limit === 'rejected' ? 0 : (b.tokens ?? 0),
      b.limit === 'rejected' ? (b.tokens ?? 0) : 0,
    ],
    note:
      b.measured < b.turns
        ? `${b.measured} of ${b.turns} turns reported tokens`
        : b.limit === 'warning'
          ? 'A limit warning was reported'
          : null,
  }));
  const anyTokens = w.recent.some((b) => b.tokens !== null);

  const limit = live.limit;
  const limitLine =
    limit && ((limit.resetsAt !== null && limit.resetsAt > now) || now - limit.ts < 6 * 3_600_000)
      ? `${limit.agentName} ${limit.status === 'rejected' ? 'hit a plan limit' : 'was warned of a plan limit'} ${durationText(now - limit.ts)} ago${
          limit.resetsAt !== null && limit.resetsAt > now
            ? `; the tool says it resets at ${clockText(limit.resetsAt)}`
            : ''
        }.`
      : null;

  return (
    <Panel
      id="window"
      title="Usage window"
      period="5-hour windows"
      note="Estimate"
      info={INFO}
      tone={limit && limit.status === 'rejected' && limitLine ? 'warn' : undefined}
      {...layout}
    >
      {!loaded && w.windows === 0 ? (
        <PanelEmpty loading={!loaded}>Reading the history…</PanelEmpty>
      ) : (
        <>
          <div className="mod-kpis">
            <dl className="mod-stats">
              <Stat
                label={a ? 'In this window' : 'Window'}
                value={a ? tokenText(a.tokens) : 'None open'}
                tone={a && a.tokens === null ? 'dim' : a ? undefined : 'dim'}
                sub={a ? `since ${clockText(a.start)}` : 'The next turn opens one'}
              />
              <Stat
                label="Ends about"
                value={a ? clockText(a.end) : '—'}
                tone={a ? undefined : 'dim'}
                sub={a ? `in ${durationText(a.remainingMs)} (estimate)` : undefined}
              />
              <Stat
                label="Pace"
                value={a ? paceText(a.pace) : paceText(w.paceNow)}
                tone={(a ? a.pace : w.paceNow) === null ? 'dim' : undefined}
                sub={
                  a && a.pace === null
                    ? 'too early to say'
                    : w.typicalPace !== null
                      ? `usual ${paceText(w.typicalPace)}`
                      : a
                        ? 'since the window opened'
                        : 'over the last hour'
                }
              />
            </dl>
          </div>
          {a && a.projected !== null && (
            <p className="mod-callout" data-tone={a.limit ? 'warn' : undefined}>
              At this pace the window would end near {tokenText(a.projected)} tokens
              {w.typical !== null ? `; a usual window is ${tokenText(w.typical)}` : ''}. An
              estimate, not a forecast of the limit.
            </p>
          )}
          {limitLine && (
            <p className="mod-callout" data-tone="warn">
              {limitLine}
            </p>
          )}
          {/* beside the reset time */}
          <LimitContinueChoices now={now} />
          {anyTokens ? (
            <>
              <BarChart
                categories={categories}
                series={SERIES}
                height={96}
                yFormat={tokenText}
                valueFormat={tokenText}
                minLabelPx={36}
                label={`Tokens in each of the last ${w.recent.length} five-hour windows`}
              />
              <ChartLegend
                items={[
                  { label: 'Window, by its first hour', fill: '1' },
                  ...(w.limitWindows > 0
                    ? [{ label: 'Hit the limit', fill: 'fail' as const, hatch: true }]
                    : []),
                ]}
              />
            </>
          ) : (
            <PanelEmpty>No turn in these windows reported its tokens.</PanelEmpty>
          )}
          <dl className="mod-stats mod-stats-foot">
            <Stat
              label="Last 5 hours"
              value={tokenText(w.last5h)}
              tone={w.last5h === null ? 'dim' : undefined}
            />
            <Stat
              label="Last 24 hours"
              value={tokenText(w.last24h)}
              tone={w.last24h === null ? 'dim' : undefined}
            />
            <Stat
              label="Last 7 days"
              value={tokenText(w.last7d)}
              tone={w.last7d === null ? 'dim' : undefined}
            />
          </dl>
          <p className="mod-fine">
            Windows are five hours long, and only agents in Crew are counted.
          </p>
        </>
      )}
    </Panel>
  );
});
