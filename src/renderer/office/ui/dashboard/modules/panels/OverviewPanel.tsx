// the overview: five figures an engineering lead reads first, each with the shape of the period
// behind it.

import { memo, type ReactNode } from 'react';
import { change } from '@shared/dashModules/aggregates';
import { changeText, percentText, tokenText } from '@shared/dashModules/format';
import { PERIOD_TEXT, type ModulePeriod } from '@shared/dashModules/prefs';
import { durationText } from '@shared/updateBoard';
import { Meter } from '../charts/ChartParts';
import { Sparkline } from '../charts/Sparkline';
import { useModuleStats } from '../data/stats';
import { useFleet } from '../data/live';
import { Panel, type PanelLayout } from '../Panel';

const PREVIOUS: Record<ModulePeriod, string> = {
  day: 'yesterday at this time',
  week: 'the 7 days before',
  month: 'the 30 days before',
};

function Tile({
  label,
  value,
  sub,
  tone,
  children,
}: {
  label: string;
  value: string;
  sub?: ReactNode;
  tone?: 'warn' | 'fail' | 'dim';
  children?: ReactNode;
}) {
  return (
    <div className="mod-tile" data-tone={tone}>
      <dt>{label}</dt>
      <dd>{value}</dd>
      <div className="mod-tile-sub">{sub}</div>
      <div className="mod-tile-viz">{children}</div>
    </div>
  );
}

export const OverviewPanel = memo(function OverviewPanel(layout: PanelLayout) {
  const { counts } = useFleet();
  const { stats } = useModuleStats();
  const { throughput, tokens, durations, quality, spec } = stats;
  const period = PERIOD_TEXT[spec.period].long;
  const none = stats.turnsEver === 0;
  const delta = changeText(change(throughput.total, throughput.previous));

  const turnsSpark = throughput.buckets.map((b) => (b.future ? null : b.total));
  const tokenSpark = tokens.buckets.map((b) =>
    b.future ? null : b.turns === 0 ? 0 : b.measured === 0 ? null : b.fresh + b.output + b.cached,
  );
  const failSpark = throughput.buckets.map((b) => (b.total > 0 ? b.error / b.total : null));

  return (
    <Panel id="overview" title="Overview" period={period} {...layout}>
      <dl className="mod-tiles">
        <Tile
          label="Working now"
          value={String(counts.working)}
          tone={counts.errors > 0 ? 'fail' : counts.waiting > 0 ? 'warn' : undefined}
          sub={
            counts.agents === 0
              ? 'No agents yet'
              : `of ${counts.agents} ${counts.agents === 1 ? 'agent' : 'agents'}${counts.waiting > 0 ? `, ${counts.waiting} waiting for you` : ''}${counts.errors > 0 ? `, ${counts.errors} in error` : ''}`
          }
        >
          <Meter
            label={`${counts.working} working, ${counts.waiting} waiting for you, ${counts.errors} in error, ${counts.idle} idle`}
            segments={[
              { key: 'working', label: 'Working', value: counts.working, fill: '1' },
              { key: 'waiting', label: 'Waiting for you', value: counts.waiting, fill: 'warn' },
              { key: 'errors', label: 'In error', value: counts.errors, fill: 'fail' },
              { key: 'idle', label: 'Idle', value: counts.idle, fill: 'stop' },
            ]}
            empty="No agents"
          />
        </Tile>
        <Tile
          label="Turns finished"
          value={none ? '—' : String(throughput.total)}
          tone={none ? 'dim' : undefined}
          sub={
            none
              ? 'None recorded yet'
              : delta
                ? `${delta} vs ${PREVIOUS[spec.period]}`
                : `${throughput.ok} completed`
          }
        >
          <Sparkline
            values={turnsSpark}
            fill="1"
            label={`Turns finished, ${period.toLowerCase()}`}
          />
        </Tile>
        <Tile
          label="Tokens"
          value={tokenText(tokens.total)}
          tone={tokens.total === null ? 'dim' : undefined}
          sub={
            tokens.turns === 0
              ? 'No turns in this period'
              : tokens.measured === 0
                ? 'No turn reported tokens'
                : `${tokens.measured} of ${tokens.turns} turns reported`
          }
        >
          <Sparkline values={tokenSpark} fill="2" label={`Tokens used, ${period.toLowerCase()}`} />
        </Tile>
        <Tile
          label="Median turn"
          value={durations.p50 === null ? '—' : durationText(durations.p50)}
          tone={durations.p50 === null ? 'dim' : undefined}
          sub={
            durations.p90 === null
              ? 'No turns in this period'
              : `90% under ${durationText(durations.p90)}`
          }
        >
          <Sparkline
            values={durations.medianByBucket}
            fill="3"
            label={`Median turn length, ${period.toLowerCase()}`}
          />
        </Tile>
        <Tile
          label="Turns that failed"
          value={percentText(quality.errorRate)}
          tone={
            quality.errorRate !== null && quality.errorRate >= 0.1
              ? 'fail'
              : quality.errorRate === null
                ? 'dim'
                : undefined
          }
          sub={
            quality.turns === 0
              ? 'No turns in this period'
              : `${quality.errorTurns} of ${quality.turns} turns`
          }
        >
          <Sparkline
            values={failSpark}
            fill="fail"
            label={`Share of turns that failed, ${period.toLowerCase()}`}
          />
        </Tile>
      </dl>
    </Panel>
  );
});
