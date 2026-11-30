// Parallel work: how many agents worked at once.

import { memo, useMemo } from 'react';
import { percentText } from '@shared/dashModules/format';
import { parallelStats } from '@shared/dashModules/metrics';
import { agentHoursText, agentsText, averageAgentsText } from '@shared/dashModules/metricText';
import { PERIOD_TEXT } from '@shared/dashModules/prefs';
import { BarChart, type BarCategory, type BarSeries } from '../charts/BarChart';
import { ChartLegend, Meter } from '../charts/ChartParts';
import { useSlowNow } from '../clock';
import { useModuleStats } from '../data/stats';
import { bucketTitle, coverNote } from '../modulesText';
import { Panel, PanelEmpty, Stat, type PanelLayout } from '../Panel';

const SERIES: readonly BarSeries[] = [{ key: 'h', label: 'Agent time', fill: '4' }];

const INFO =
  'Worked out from when each turn started and ended (a turn still running counts up to now). "Most at once" is the highest number of turns open at the same moment. "Average" is agent time divided by the time at least one agent was working. A turn counts for its whole length, including the time it waited for you. This is concurrency, not output.';

export const ParallelPanel = memo(function ParallelPanel(layout: PanelLayout) {
  const { stats, turns, horizon, loaded } = useModuleStats();
  const now = useSlowNow();
  const { spec } = stats;
  const p = useMemo(() => parallelStats(turns, spec, now), [turns, spec, now]);
  const period = PERIOD_TEXT[spec.period].long;
  const hours = (ms: number): number => Math.round((ms / 3_600_000) * 100) / 100;

  const categories: BarCategory[] = p.buckets.map((b) => ({
    label: b.label,
    title: bucketTitle(b, spec.unit),
    values: [hours(b.agentMs)],
    future: b.future,
    note: b.peak > 0 ? `Most at once: ${agentsText(b.peak)}` : null,
  }));
  const shares = p.shares;
  const names = ['1 agent', '2 agents', '3 agents', '4 or more'];

  return (
    <Panel
      id="parallel"
      title="Parallel work"
      period={period}
      note={coverNote(spec.from, horizon)}
      info={INFO}
      {...layout}
    >
      <div className="mod-kpis">
        <dl className="mod-stats">
          <Stat
            label="Most at once"
            value={p.peak > 0 ? String(p.peak) : '—'}
            tone={p.peak > 0 ? undefined : 'dim'}
            sub={p.peak > 0 ? (p.peak === 1 ? 'agent' : 'agents') : undefined}
          />
          <Stat
            label="Average"
            value={p.average === null ? '—' : averageAgentsText(p.average)}
            tone={p.average === null ? 'dim' : undefined}
            sub={p.average === null ? undefined : 'while any worked'}
          />
          <Stat
            label="Agent time"
            value={p.agentMs > 0 ? agentHoursText(p.agentMs) : '—'}
            tone={p.agentMs > 0 ? undefined : 'dim'}
            sub={p.activeMs > 0 ? `in ${agentHoursText(p.activeMs)} on the clock` : undefined}
          />
        </dl>
      </div>
      {p.agentMs === 0 ? (
        <PanelEmpty loading={!loaded}>
          {!loaded ? 'Reading the history…' : 'No agent worked in this period.'}
        </PanelEmpty>
      ) : (
        <>
          <BarChart
            categories={categories}
            series={SERIES}
            height={128}
            yFormat={(n) => `${n} h`}
            valueFormat={(n) => `${n} h`}
            minLabelPx={spec.unit === 'hour' ? 30 : 26}
            label={`Agent time per ${spec.unit}, ${period.toLowerCase()}: ${agentHoursText(p.agentMs)} in all, most ${agentsText(p.peak)} at once`}
          />
          {shares && (
            <div className="mod-list-block">
              <h3>How the time on the clock was spent</h3>
              <Meter
                label={`Share of the active time: ${names.map((n, i) => `${n} ${percentText(shares[i]!)}`).join(', ')}`}
                segments={shares.map((v, i) => ({
                  key: names[i]!,
                  label: names[i]!,
                  value: v,
                  fill: (['1', '2', '3', '4'] as const)[i]!,
                }))}
              />
              <ChartLegend
                items={shares.map((v, i) => ({
                  label: names[i]!,
                  fill: (['1', '2', '3', '4'] as const)[i]!,
                  value: percentText(v),
                }))}
              />
            </div>
          )}
        </>
      )}
    </Panel>
  );
});
