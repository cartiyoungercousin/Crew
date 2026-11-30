// Tools: what the agents did with their hands.

import { memo, useMemo } from 'react';
import { percentText } from '@shared/dashModules/format';
import { toolStats } from '@shared/dashModules/metrics';
import { PERIOD_TEXT } from '@shared/dashModules/prefs';
import { FACT_KINDS } from '@shared/turnFacts';
import { BarChart, type BarCategory, type BarSeries } from '../charts/BarChart';
import { ChartLegend, type Fill } from '../charts/ChartParts';
import { useModuleStats } from '../data/stats';
import { bucketTitle, coverNote } from '../modulesText';
import { Panel, PanelEmpty, Stat, type PanelLayout } from '../Panel';
import { countedNote, Rows, type RowItem } from './metricParts';

const NAMES = ['Reads', 'Edits', 'Commands', 'Web', 'Helpers', 'Other'];
const FILLS: readonly Fill[] = ['1', '2', '3', '4', '5', 'other'];
const SERIES: readonly BarSeries[] = FACT_KINDS.map((kind, i) => ({
  key: kind,
  label: NAMES[i]!,
  fill: FILLS[i]!,
}));

const INFO =
  "Counts the tool calls that ran, by kind, from each turn's record. A call is failed when the tool reported an error (a failing test run counts). Calls you refused or a guard rule blocked never ran and are not counted. A repeat failure is one call (same tool, same input) that failed 3 or more times in a turn.";

export const ToolsPanel = memo(function ToolsPanel(layout: PanelLayout) {
  const { stats, turns, horizon, loaded } = useModuleStats();
  const { spec } = stats;
  const t = useMemo(() => toolStats(turns, spec), [turns, spec]);
  const period = PERIOD_TEXT[spec.period].long;

  const categories: BarCategory[] = t.buckets.map((b) => ({
    label: b.label,
    title: bucketTitle(b, spec.unit),
    values: [...b.counts],
    future: b.future,
  }));
  const maxCalls = t.byKind.reduce((m, k) => Math.max(m, k.calls), 0);
  const rows: RowItem[] = t.byKind.slice(0, 5).map((k) => ({
    id: k.kind,
    name: k.name,
    share: maxCalls > 0 ? k.calls / maxCalls : null,
    value: String(k.calls),
    note: k.failed > 0 ? `${k.failed} failed (${percentText(k.failRate)})` : 'none failed',
    fill: k.failed > 0 ? 'warn' : '1',
  }));
  const note = countedNote(t.counted, t.of, 'its tool calls') || coverNote(spec.from, horizon);

  return (
    <Panel id="tools" title="Tools" period={period} note={note} info={INFO} {...layout}>
      <div className="mod-kpis">
        <dl className="mod-stats">
          <Stat
            label="Tool calls"
            value={t.calls > 0 ? t.calls.toLocaleString('en-US') : '—'}
            tone={t.calls > 0 ? undefined : 'dim'}
            sub={t.callsPerTurn !== null ? `usually ${t.callsPerTurn} a turn` : undefined}
          />
          <Stat
            label="Failed"
            value={percentText(t.failRate)}
            tone={t.failRate === null ? 'dim' : t.failRate >= 0.15 ? 'fail' : undefined}
            sub={t.calls > 0 ? `${t.failed} of ${t.calls.toLocaleString('en-US')}` : undefined}
          />
          <Stat
            label="Repeat failures"
            value={t.counted > 0 ? String(t.loopTurns) : '—'}
            tone={t.loopTurns > 0 ? 'warn' : t.counted > 0 ? undefined : 'dim'}
            sub={t.counted > 0 ? (t.loopTurns === 1 ? 'turn' : 'turns') : undefined}
          />
        </dl>
        <ChartLegend items={SERIES.map((s) => ({ label: s.label, fill: s.fill }))} />
      </div>
      {t.calls === 0 ? (
        <PanelEmpty loading={!loaded}>
          {!loaded ? 'Reading the history…' : 'No tool calls recorded in this period.'}
        </PanelEmpty>
      ) : (
        <>
          <BarChart
            categories={categories}
            series={SERIES}
            integer
            height={104}
            minLabelPx={spec.unit === 'hour' ? 30 : 26}
            label={`Tool calls per ${spec.unit}, ${period.toLowerCase()}: ${t.calls} in all, ${t.failed} failed`}
          />
          <div className="mod-list-block">
            <h3>Calls and failures by kind</h3>
            <Rows rows={rows} empty="No calls" label="Tool calls and failures by kind" />
          </div>
        </>
      )}
    </Panel>
  );
});
