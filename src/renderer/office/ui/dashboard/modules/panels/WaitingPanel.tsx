// waiting on you: how long the agents sat behind an approval card.

import { memo, useMemo } from 'react';
import { percentText } from '@shared/dashModules/format';
import { waitingStats } from '@shared/dashModules/metrics';
import { cardsText, waitUnit } from '@shared/dashModules/metricText';
import { PERIOD_TEXT } from '@shared/dashModules/prefs';
import { durationText } from '@shared/updateBoard';
import { BarChart, type BarCategory, type BarSeries } from '../charts/BarChart';
import { useModuleStats } from '../data/stats';
import { bucketTitle, coverNote } from '../modulesText';
import { Panel, PanelEmpty, Stat, type PanelLayout } from '../Panel';
import { countedNote } from './metricParts';

const INFO =
  "Each approval card is timed from when the agent asked to when you answered. A turn's waiting time is the time at least one card was open (cards open together count once). The share is that time divided by the time those turns ran. Only turns whose cards Crew holds are counted; a terminal session is answered in the terminal.";

export const WaitingPanel = memo(function WaitingPanel(layout: PanelLayout) {
  const { stats, turns, horizon, loaded } = useModuleStats();
  const { spec } = stats;
  const w = useMemo(() => waitingStats(turns, spec), [turns, spec]);
  const period = PERIOD_TEXT[spec.period].long;
  const unit = waitUnit(w.peak);
  const fmt = (n: number): string => `${Number.isInteger(n) ? n : n.toFixed(1)}${unit.suffix}`;
  const categories: BarCategory[] = w.buckets.map((b) => ({
    label: b.label,
    title: bucketTitle(b, spec.unit),
    values: [b.waitMs / unit.div],
    future: b.future,
    note: b.cards > 0 ? cardsText(b.cards) : null,
  }));
  const note = countedNote(w.counted, w.of, 'its approvals') || coverNote(spec.from, horizon);

  return (
    <Panel id="waiting" title="Waiting on you" period={period} note={note} info={INFO} {...layout}>
      <div className="mod-kpis">
        <dl className="mod-stats">
          <Stat
            label="Time waited"
            value={w.cards > 0 ? durationText(w.waitMs) : '—'}
            tone={w.cards > 0 ? undefined : 'dim'}
            sub={w.cards > 0 ? cardsText(w.cards) : 'no cards'}
          />
          <Stat
            label="Usual answer"
            value={w.p50 === null ? '—' : durationText(w.p50)}
            tone={w.p50 === null ? 'dim' : undefined}
            sub={w.p90 === null ? undefined : `90% under ${durationText(w.p90)}`}
          />
          <Stat
            label="Of run time"
            value={percentText(w.blockedShare)}
            tone={w.blockedShare === null ? 'dim' : w.blockedShare >= 0.25 ? 'warn' : undefined}
            sub={w.slow > 0 ? `${w.slow} waited over a minute` : undefined}
          />
        </dl>
      </div>
      {w.cards === 0 ? (
        <PanelEmpty loading={!loaded}>
          {!loaded
            ? 'Reading the history…'
            : w.counted === 0
              ? 'No turn of this period was recorded with its approvals.'
              : 'No approval cards in this period. They appear when an agent asks before editing or running something.'}
        </PanelEmpty>
      ) : (
        <BarChart
          categories={categories}
          series={[{ key: 'wait', label: 'Time waited', fill: '2' } satisfies BarSeries]}
          height={140}
          yFormat={fmt}
          valueFormat={(n) => `${fmt(Math.round(n * 10) / 10)}`}
          minLabelPx={spec.unit === 'hour' ? 30 : 26}
          label={`Time agents waited for you per ${spec.unit}, ${period.toLowerCase()}: ${durationText(w.waitMs)} in all`}
        />
      )}
    </Panel>
  );
});
