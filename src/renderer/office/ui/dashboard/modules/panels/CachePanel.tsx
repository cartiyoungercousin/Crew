import { memo, useMemo } from 'react';
import { percentText } from '@shared/dashModules/format';
import { cacheStats } from '@shared/dashModules/metrics';
import { PERIOD_TEXT } from '@shared/dashModules/prefs';
import { LineChart, type LineCategory, type LineSeries } from '../charts/LineChart';
import { useUsageLive } from '../data/live';
import { useModuleStats } from '../data/stats';
import { bucketTitle, coverNote } from '../modulesText';
import { Panel, PanelEmpty, Stat, type PanelLayout } from '../Panel';
import { Rows, type RowItem } from './metricParts';

const INFO =
  'Cache hit rate = cached reads divided by everything the prompts carried (new input + cache writes + cached reads), over the turns that reported tokens. A turn that showed no cache figure at all is left out. Compactions and the fullest the context got come from each turn\'s record. "Context now" is each agent\'s fill as the tool last reported it.';

export const CachePanel = memo(function CachePanel(layout: PanelLayout) {
  const { stats, turns, horizon, loaded } = useModuleStats();
  const live = useUsageLive();
  const { spec } = stats;
  const c = useMemo(() => cacheStats(turns, spec), [turns, spec]);
  const period = PERIOD_TEXT[spec.period].long;

  const categories: LineCategory[] = c.buckets.map((b) => ({
    label: b.label,
    title: bucketTitle(b, spec.unit),
    future: b.future,
  }));
  const series: LineSeries[] = [
    {
      key: 'rate',
      label: 'Cache hit rate',
      fill: '1',
      values: c.buckets.map((b) => (b.rate === null ? null : Math.round(b.rate * 1000) / 10)),
    },
  ];
  const contextRows: RowItem[] = live.contexts.map((r) => ({
    id: r.id,
    name: r.name,
    share: r.percent / 100,
    value: `${r.percent}%`,
    note: r.label.replace(/^\d+% of /, 'of '),
    fill: r.level === 'high' ? 'fail' : r.level === 'warn' ? 'warn' : '1',
  }));
  const note =
    c.measured > 0 && c.counted < c.measured
      ? `Rate from ${c.counted} of ${c.measured} turns`
      : coverNote(spec.from, horizon);

  return (
    <Panel id="cache" title="Cache and context" period={period} note={note} info={INFO} {...layout}>
      <div className="mod-kpis">
        <dl className="mod-stats">
          <Stat
            label="Cache hit rate"
            value={percentText(c.rate)}
            tone={c.rate === null ? 'dim' : undefined}
            sub={c.rate === null ? 'no cache figures' : `over ${c.counted} turns`}
          />
          <Stat
            label="Compacted"
            value={c.factTurns > 0 ? String(c.compactedTurns) : '—'}
            tone={c.factTurns > 0 ? undefined : 'dim'}
            sub={c.factTurns > 0 ? `of ${c.factTurns} turns` : undefined}
          />
          <Stat
            label="Usual peak context"
            value={percentText(c.contextMedian)}
            tone={c.contextMedian === null ? 'dim' : c.contextMedian >= 0.7 ? 'warn' : undefined}
            sub={c.contextHigh > 0 ? `${c.contextHigh} reached 80%+` : undefined}
          />
        </dl>
      </div>
      {c.rate === null ? (
        <PanelEmpty loading={!loaded}>
          {!loaded
            ? 'Reading the history…'
            : 'No turn in this period showed cache figures. Some tools report none.'}
        </PanelEmpty>
      ) : (
        <LineChart
          categories={categories}
          series={series}
          height={120}
          yFormat={(n) => `${n}%`}
          valueFormat={(n) => `${n}%`}
          minLabelPx={spec.unit === 'hour' ? 30 : 26}
          label={`Cache hit rate per ${spec.unit}, ${period.toLowerCase()}: ${percentText(c.rate)} overall`}
        />
      )}
      <div className="mod-list-block">
        <h3>Context now</h3>
        <Rows
          rows={contextRows}
          empty="No agent has reported how full its context is"
          label="How full each agent's context is"
        />
      </div>
    </Panel>
  );
});
