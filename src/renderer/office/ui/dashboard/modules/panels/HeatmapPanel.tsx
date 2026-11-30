// Activity: when the work happens

import { memo, useMemo } from 'react';
import { HEAT_ROWS, heatInsights } from '@shared/dashModules/aggregates';
import { hourSpanText, percentText, turnsText } from '@shared/dashModules/format';
import { PERIOD_TEXT } from '@shared/dashModules/prefs';
import { HeatmapChart } from '../charts/HeatmapChart';
import { useModuleStats } from '../data/stats';
import { coverNote } from '../modulesText';
import { Panel, PanelEmpty, Stat, type PanelLayout } from '../Panel';

export const HeatmapPanel = memo(function HeatmapPanel(layout: PanelLayout) {
  const { stats, horizon, loaded } = useModuleStats();
  const { heat, heatSpec } = stats;
  const period = PERIOD_TEXT[heatSpec.period].long;
  const busiest = heat.busiest;
  const insights = useMemo(() => heatInsights(heat), [heat]);
  const hour = (h: number): string => `${String(h).padStart(2, '0')}:00`;
  return (
    <Panel
      id="heatmap"
      title="Activity"
      period={period}
      note={coverNote(heatSpec.from, horizon)}
      {...layout}
    >
      {heat.total === 0 ? (
        <PanelEmpty loading={!loaded}>
          {loaded ? 'No turns started in this period.' : 'Reading the history…'}
        </PanelEmpty>
      ) : (
        <>
          <div className="mod-kpis">
            <div className="mod-kpi">
              <span className="mod-kpi-value">{heat.total}</span>
              <span className="mod-kpi-label">
                {heat.total === 1 ? 'turn started' : 'turns started'}
              </span>
            </div>
            <div className="mod-heat-legend" aria-hidden="true">
              <span>Fewer</span>
              <span className="mod-heat-ramp" />
              <span>More</span>
            </div>
          </div>
          <dl className="mod-stats">
            {insights.busiestDay && (
              <Stat
                label="Busiest day"
                value={HEAT_ROWS[insights.busiestDay.row]!}
                sub={turnsText(insights.busiestDay.turns)}
              />
            )}
            {insights.busiestHour && (
              <Stat
                label="Busiest hour"
                value={hour(insights.busiestHour.hour)}
                sub={turnsText(insights.busiestHour.turns)}
              />
            )}
            <Stat
              label="On weekends"
              value={percentText(insights.weekendShare)}
              sub="of the turns"
            />
          </dl>
          <HeatmapChart
            cells={heat.cells}
            rows={HEAT_ROWS}
            max={heat.max}
            height={176}
            title={(row, h) => `${HEAT_ROWS[row]}, ${hourSpanText(h)}`}
            label={`When turns start, ${period.toLowerCase()}: day of the week by hour. ${heat.total} turns${busiest ? `, busiest ${HEAT_ROWS[busiest.row]} at ${hour(busiest.hour)}` : ''}. Use the arrow keys to read each hour.`}
          />
        </>
      )}
    </Panel>
  );
});
