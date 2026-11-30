import { memo, useState } from 'react';
import { DURATION_EDGES, binPosition } from '@shared/dashModules/aggregates';
import { PERIOD_TEXT } from '@shared/dashModules/prefs';
import { durationText } from '@shared/updateBoard';
import { openRunView } from '../../../runview';
import { Histogram, type HistBin, type HistMarker } from '../charts/Histogram';
import { LineChart, type LineCategory, type LineSeries } from '../charts/LineChart';
import { useModuleStats } from '../data/stats';
import { axisUnit, binTitle, bucketTitle, coverNote, edgeText } from '../modulesText';
import { Panel, PanelEmpty, Stat, type PanelLayout } from '../Panel';

const EDGES = DURATION_EDGES.map(edgeText);

export const DurationPanel = memo(function DurationPanel(layout: PanelLayout) {
  const { stats, horizon, loaded } = useModuleStats();
  const [view, setView] = useState<'spread' | 'trend'>('spread');
  const { durations: d, spec } = stats;
  const period = PERIOD_TEXT[spec.period].long;

  const bins: HistBin[] = d.bins.map((b) => ({ count: b.count, title: binTitle(b) }));
  const markers: HistMarker[] =
    d.p50 !== null && d.p90 !== null
      ? [
          { at: binPosition(d.bins, d.p50), label: `median ${durationText(d.p50)}` },
          { at: binPosition(d.bins, d.p90), label: `90% under ${durationText(d.p90)}` },
        ]
      : [];

  const unit = axisUnit(d.p90 === null ? 0 : Math.max(...d.p90ByBucket.map((v) => v ?? 0)));
  const categories: LineCategory[] = d.medianByBucket.map((_, i) => ({
    label: spec.buckets[i]!.label,
    title: bucketTitle(spec.buckets[i]!, spec.unit),
    future: spec.buckets[i]!.future,
  }));
  const series: LineSeries[] = [
    {
      key: 'p90',
      label: '90% under',
      fill: '2',
      values: d.p90ByBucket.map((v) => (v === null ? null : v / unit.div)),
    },
    {
      key: 'p50',
      label: 'Median',
      fill: '1',
      area: true,
      values: d.medianByBucket.map((v) => (v === null ? null : v / unit.div)),
    },
  ];

  return (
    <Panel
      id="duration"
      title="Turn duration"
      period={period}
      note={coverNote(spec.from, horizon)}
      {...layout}
    >
      <div className="mod-kpis">
        <dl className="mod-stats">
          <Stat
            label="Median"
            value={d.p50 === null ? '—' : durationText(d.p50)}
            tone={d.p50 === null ? 'dim' : undefined}
          />
          <Stat
            label="90% under"
            value={d.p90 === null ? '—' : durationText(d.p90)}
            tone={d.p90 === null ? 'dim' : undefined}
          />
          <Stat
            label="Longest"
            value={d.max === null ? '—' : durationText(d.max)}
            tone={d.max === null ? 'dim' : undefined}
          />
        </dl>
        <div className="mod-seg" role="group" aria-label="Chart">
          <button type="button" aria-pressed={view === 'spread'} onClick={() => setView('spread')}>
            Spread
          </button>
          <button type="button" aria-pressed={view === 'trend'} onClick={() => setView('trend')}>
            Trend
          </button>
        </div>
      </div>
      {d.count === 0 ? (
        <PanelEmpty loading={!loaded}>
          {loaded ? 'No finished turns in this period.' : 'Reading the history…'}
        </PanelEmpty>
      ) : view === 'spread' ? (
        <Histogram
          bins={bins}
          edges={EDGES}
          markers={markers}
          height={150}
          label={`How long ${d.count} turns took, ${period.toLowerCase()}: median ${durationText(d.p50 ?? 0)}, 90% under ${durationText(d.p90 ?? 0)}, longest ${durationText(d.max ?? 0)}`}
        />
      ) : (
        <LineChart
          categories={categories}
          series={series}
          height={150}
          yFormat={(n) => `${n}${unit.suffix}`}
          valueFormat={(n) => `${Math.round(n * 10) / 10}${unit.suffix}`}
          minLabelPx={spec.unit === 'hour' ? 30 : 26}
          label={`Median and 90th percentile turn length per ${spec.unit}, ${period.toLowerCase()}`}
          emptyText="No turns in this period"
        />
      )}
      {d.slowest.length > 0 && (
        <div className="mod-list-block">
          <h3>Slowest turns</h3>
          <ul className="mod-links">
            {d.slowest.slice(0, 4).map((t) => (
              <li key={t.key}>
                <button
                  type="button"
                  className="mod-link"
                  onClick={() => openRunView({ agentId: t.agentId, turnId: t.turnId })}
                  aria-label={`Show the run: ${t.title ?? 'a turn'} by ${t.agentName}, ${durationText(t.durationMs)}`}
                >
                  <span className="mod-link-main">{t.title}</span>
                  <span className="mod-link-meta">{t.agentName}</span>
                  <span className="mod-link-value">{durationText(t.durationMs)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
});
