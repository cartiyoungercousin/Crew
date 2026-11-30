import { memo, useMemo } from 'react';
import { costStats } from '@shared/dashModules/metrics';
import { PERIOD_TEXT } from '@shared/dashModules/prefs';
import { PRICE_AS_OF, usdText } from '@shared/pricing';
import { BarChart, type BarCategory, type BarSeries } from '../charts/BarChart';
import { useModuleStats } from '../data/stats';
import { bucketTitle } from '../modulesText';
import { Panel, PanelEmpty, type PanelLayout } from '../Panel';
import { Rows, type RowItem } from './metricParts';

const SERIES: readonly BarSeries[] = [{ key: 'usd', label: 'API-equivalent estimate', fill: '3' }];

const PRICE_DATE_TEXT = (() => {
  const [y, m, d] = PRICE_AS_OF.split('-').map(Number);
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return `${d} ${months[(m ?? 1) - 1]} ${y}`;
})();

const INFO =
  "Tokens times the makers' published list prices per million tokens (new input, output, cache reads and cache writes at the 5-minute rate), by the model each turn reported. API-equivalent only: a subscription is not billed per token, so this is not what you pay. A model missing from the price table shows a dash. Prices are static (shared/pricing.ts), read from the makers' pricing pages on 23 Nov 2026.";

export const CostPanel = memo(function CostPanel(layout: PanelLayout) {
  const { stats, turns, loaded } = useModuleStats();
  const { spec } = stats;
  const c = useMemo(() => costStats(turns, spec), [turns, spec]);
  const period = PERIOD_TEXT[spec.period].long;
  const asOf = PRICE_DATE_TEXT;

  const categories: BarCategory[] = c.buckets.map((b) => ({
    label: b.label,
    title: bucketTitle(b, spec.unit),
    values: [Math.round(b.usd * 100) / 100],
    future: b.future,
  }));
  const maxModel = c.byModel.reduce((m, r) => Math.max(m, r.usd), 0);
  const rows: RowItem[] = c.byModel.slice(0, 4).map((r) => ({
    id: r.model,
    name: r.model,
    share: maxModel > 0 ? r.usd / maxModel : null,
    value: `${r.floor ? '≥ ' : ''}${usdText(r.usd)}`,
    note: `${r.turns} ${r.turns === 1 ? 'turn' : 'turns'}`,
    fill: '3',
  }));
  const unpricedNote =
    c.unpriced > 0
      ? `${c.unpriced} ${c.unpriced === 1 ? 'turn' : 'turns'} on a model with no listed price (${c.unknownModels.join(', ')}) shown as —`
      : '';

  return (
    <Panel
      id="cost"
      title="Estimated cost"
      period={period}
      note="API-equivalent estimate, not a bill"
      info={INFO}
      {...layout}
    >
      <div className="mod-kpis">
        <div className="mod-kpi">
          <span className="mod-kpi-value" data-dim={c.usd === null ? 'true' : undefined}>
            {c.usd === null ? '—' : `${c.floor ? '≥ ' : '≈ '}${usdText(c.usd)}`}
          </span>
          <span className="mod-kpi-label">at list prices</span>
          <span className="mod-kpi-sub">
            {c.measured === 0
              ? 'No turn reported tokens'
              : `Priced ${c.priced} of ${c.measured} turns that reported tokens`}
          </span>
        </div>
      </div>
      {c.usd === null ? (
        <PanelEmpty loading={!loaded}>
          {!loaded
            ? 'Reading the history…'
            : c.measured === 0
              ? 'No turn in this period reported its tokens.'
              : unpricedNote}
        </PanelEmpty>
      ) : (
        <>
          <BarChart
            categories={categories}
            series={SERIES}
            height={112}
            yFormat={(n) => usdText(n)}
            valueFormat={(n) => usdText(n)}
            minLabelPx={spec.unit === 'hour' ? 30 : 26}
            label={`API-equivalent cost estimate per ${spec.unit}, ${period.toLowerCase()}: ${usdText(c.usd)}. Not a bill.`}
          />
          <div className="mod-list-block">
            <h3>By model</h3>
            <Rows rows={rows} empty="No priced models" label="Estimated cost by model" />
          </div>
        </>
      )}
      <p className="mod-fine">
        {unpricedNote !== '' ? `${unpricedNote}. ` : ''}A subscription is billed by plan, not by
        token. List prices as of {asOf}.
      </p>
    </Panel>
  );
});
