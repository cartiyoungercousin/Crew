// Throughput: turns finished per hour (today) or per day (7 and 30 days), split by how they ended

import { memo } from 'react';
import { change } from '@shared/dashModules/aggregates';
import { changeText } from '@shared/dashModules/format';
import { PERIOD_TEXT } from '@shared/dashModules/prefs';
import { BarChart, type BarCategory, type BarSeries } from '../charts/BarChart';
import { ChartLegend } from '../charts/ChartParts';
import { useModuleStats } from '../data/stats';
import { bucketTitle, coverNote } from '../modulesText';
import { Panel, PanelEmpty, type PanelLayout } from '../Panel';

const SERIES: readonly BarSeries[] = [
  { key: 'ok', label: 'Completed', fill: 'ok' },
  { key: 'stopped', label: 'Stopped', fill: 'stop' },
  { key: 'error', label: 'Failed', fill: 'fail', hatch: true },
];

const PREVIOUS = {
  day: 'yesterday at this time',
  week: 'the 7 days before',
  month: 'the 30 days before',
} as const;

export const ThroughputPanel = memo(function ThroughputPanel(layout: PanelLayout) {
  const { stats, horizon, loaded } = useModuleStats();
  const { throughput: t, spec } = stats;
  const period = PERIOD_TEXT[spec.period].long;
  const categories: BarCategory[] = t.buckets.map((b) => ({
    label: b.label,
    title: bucketTitle(b, spec.unit),
    values: [b.ok, b.stopped, b.error],
    future: b.future,
  }));
  const peak = t.buckets.reduce((best, b) => (b.total > best.total ? b : best), t.buckets[0]!);
  const delta = changeText(change(t.total, t.previous));
  return (
    <Panel
      id="throughput"
      title="Throughput"
      period={period}
      note={coverNote(spec.from, horizon)}
      {...layout}
    >
      <div className="mod-kpis">
        <div className="mod-kpi">
          <span className="mod-kpi-value">{t.total}</span>
          <span className="mod-kpi-label">
            {t.total === 1 ? 'turn finished' : 'turns finished'}
          </span>
          {delta && (
            <span className="mod-kpi-sub">
              {delta} vs {PREVIOUS[spec.period]}
            </span>
          )}
        </div>
        <ChartLegend
          items={[
            { label: 'Completed', fill: 'ok', value: String(t.ok) },
            { label: 'Stopped', fill: 'stop', value: String(t.stopped) },
            { label: 'Failed', fill: 'fail', hatch: true, value: String(t.error) },
          ]}
        />
      </div>
      {stats.turnsEver === 0 ? (
        <PanelEmpty loading={!loaded}>
          {loaded
            ? 'No finished turns recorded yet. They appear here as agents finish.'
            : 'Reading the history…'}
        </PanelEmpty>
      ) : (
        <BarChart
          categories={categories}
          series={SERIES}
          integer
          height={176}
          minLabelPx={spec.unit === 'hour' ? 30 : 26}
          label={`Turns finished per ${spec.unit}, ${period.toLowerCase()}: ${t.total} in all, ${t.ok} finished, ${t.stopped} stopped, ${t.error} failed${t.peak > 0 ? `; most in ${bucketTitle(peak, spec.unit)} (${peak.total})` : ''}`}
          valueFormat={(n) => String(n)}
          emptyText="No turns finished in this period"
        />
      )}
    </Panel>
  );
});
