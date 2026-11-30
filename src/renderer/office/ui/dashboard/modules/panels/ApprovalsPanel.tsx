import { memo, useMemo } from 'react';
import { percentText } from '@shared/dashModules/format';
import { approvalStats } from '@shared/dashModules/metrics';
import { PERIOD_TEXT } from '@shared/dashModules/prefs';
import { BarChart, type BarCategory, type BarSeries } from '../charts/BarChart';
import { ChartLegend } from '../charts/ChartParts';
import { useModuleStats } from '../data/stats';
import { bucketTitle, coverNote } from '../modulesText';
import { Panel, PanelEmpty, Stat, type PanelLayout } from '../Panel';
import { countedNote, Rows, type RowItem } from './metricParts';

const SERIES: readonly BarSeries[] = [
  { key: 'allowed', label: 'Allowed', fill: 'ok' },
  { key: 'refused', label: 'Refused', fill: 'fail', hatch: true },
];

const INFO =
  'Counts the approval cards you answered, from each turn\'s record: allowed (once or always) and refused, by the kind of tool. "Asked most" groups cards by command head (git status, npm test) or tool and is read from the turns the Run history still holds; one that was asked 3 or more times, never refused and never flagged risky is marked as a candidate for a standing rule. Only cards Crew holds are counted.';

export const ApprovalsPanel = memo(function ApprovalsPanel(layout: PanelLayout) {
  const { stats, turns, horizon, loaded } = useModuleStats();
  const { spec } = stats;
  const a = useMemo(() => approvalStats(turns, spec), [turns, spec]);
  const period = PERIOD_TEXT[spec.period].long;
  const total = a.allowed + a.refused;

  const categories: BarCategory[] = a.buckets.map((b) => ({
    label: b.label,
    title: bucketTitle(b, spec.unit),
    values: [b.allowed, b.refused],
    future: b.future,
  }));
  const maxKind = a.byKind.reduce((m, k) => Math.max(m, k.allowed + k.refused), 0);
  const kindRows: RowItem[] = a.byKind.slice(0, 4).map((k) => ({
    id: k.kind,
    name: k.name,
    share: maxKind > 0 ? (k.allowed + k.refused) / maxKind : null,
    value: String(k.allowed + k.refused),
    note: k.refused > 0 ? `${k.refused} refused` : 'all allowed',
    fill: k.refused > 0 ? 'warn' : 'ok',
  }));
  const maxAsked = a.asked.reduce((m, r) => Math.max(m, r.count), 0);
  const askedRows: RowItem[] = a.asked.slice(0, 3).map((r) => ({
    id: r.key,
    name: r.key,
    share: maxAsked > 0 ? r.count / maxAsked : null,
    value: `${r.count}x`,
    note: r.candidate
      ? 'never refused'
      : r.risky
        ? 'flagged risky'
        : r.refused > 0
          ? `${r.refused} refused`
          : '',
    fill: r.candidate ? 'ok' : 'other',
  }));
  const note = countedNote(a.counted, a.of, 'its approvals') || coverNote(spec.from, horizon);

  return (
    <Panel id="approvals" title="Approvals" period={period} note={note} info={INFO} {...layout}>
      <div className="mod-kpis">
        <dl className="mod-stats">
          <Stat
            label="Allowed"
            value={total > 0 ? String(a.allowed) : '—'}
            tone={total > 0 ? undefined : 'dim'}
            sub={a.always > 0 ? `${a.always} as always` : undefined}
          />
          <Stat
            label="Refused"
            value={total > 0 ? String(a.refused) : '—'}
            tone={total > 0 ? undefined : 'dim'}
          />
          <Stat
            label="Allow rate"
            value={percentText(a.allowRate)}
            tone={a.allowRate === null ? 'dim' : undefined}
            sub={total > 0 ? `of ${total} cards` : undefined}
          />
        </dl>
        <ChartLegend
          items={[
            { label: 'Allowed', fill: 'ok' },
            { label: 'Refused', fill: 'fail', hatch: true },
          ]}
        />
      </div>
      {total === 0 ? (
        <PanelEmpty loading={!loaded}>
          {!loaded
            ? 'Reading the history…'
            : 'No approval cards were answered in this period. Cards appear when an agent asks before editing or running something.'}
        </PanelEmpty>
      ) : (
        <>
          <BarChart
            categories={categories}
            series={SERIES}
            integer
            height={96}
            minLabelPx={spec.unit === 'hour' ? 30 : 26}
            label={`Approval cards answered per ${spec.unit}, ${period.toLowerCase()}: ${a.allowed} allowed, ${a.refused} refused`}
          />
          <div className="mod-list-block">
            <h3>By kind of tool</h3>
            <Rows rows={kindRows} empty="Nothing asked" label="Approval cards by kind of tool" />
          </div>
          <div className="mod-list-block">
            <h3>Asked most</h3>
            <Rows
              rows={askedRows}
              empty="The Run history holds no card details for this period"
              label="Requests asked most often"
            />
          </div>
        </>
      )}
    </Panel>
  );
});
