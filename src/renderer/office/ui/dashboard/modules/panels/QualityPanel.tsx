import { memo } from 'react';
import { XCircle } from 'lucide-react';
import { ageText, percentText } from '@shared/dashModules/format';
import { PERIOD_TEXT } from '@shared/dashModules/prefs';
import { finishedAt } from '@shared/dashModules/turns';
import { Icon } from '../../../../../shared/theme/Icon';
import { openRunView } from '../../../runview';
import { BarChart, type BarCategory, type BarSeries } from '../charts/BarChart';
import { ChartLegend } from '../charts/ChartParts';
import { useSlowNow } from '../clock';
import { useModuleStats } from '../data/stats';
import { bucketTitle, coverNote } from '../modulesText';
import { Panel, PanelEmpty, Stat, type PanelLayout } from '../Panel';

const SERIES: readonly BarSeries[] = [
  { key: 'passed', label: 'Passed', fill: 'ok' },
  { key: 'failed', label: 'Failed', fill: 'fail', hatch: true },
];

export const QualityPanel = memo(function QualityPanel(layout: PanelLayout) {
  const { stats, horizon, loaded } = useModuleStats();
  const now = useSlowNow();
  const { quality: q, spec } = stats;
  const period = PERIOD_TEXT[spec.period].long;
  const categories: BarCategory[] = q.buckets.map((b) => ({
    label: b.label,
    title: bucketTitle(b, spec.unit),
    values: [b.passed, b.failed],
    future: b.future,
  }));
  return (
    <Panel
      id="quality"
      title="Quality"
      period={period}
      note={coverNote(spec.from, horizon)}
      {...layout}
    >
      <div className="mod-kpis">
        <dl className="mod-stats">
          <Stat
            label="Test runs failed"
            value={percentText(q.failureRate)}
            tone={q.failureRate === null ? 'dim' : q.failureRate >= 0.2 ? 'fail' : undefined}
            sub={q.runs > 0 ? `${q.failedRuns} of ${q.runs}` : 'none run'}
          />
          <Stat
            label="Turns that failed"
            value={percentText(q.errorRate)}
            tone={q.errorRate === null ? 'dim' : q.errorRate >= 0.1 ? 'fail' : undefined}
            sub={q.turns > 0 ? `${q.errorTurns} of ${q.turns}` : 'none yet'}
          />
        </dl>
        <ChartLegend
          items={[
            { label: 'Passed', fill: 'ok' },
            { label: 'Failed', fill: 'fail', hatch: true },
          ]}
        />
      </div>
      {q.runs === 0 ? (
        <PanelEmpty loading={!loaded}>
          {loaded
            ? 'No test runs recorded in this period. Test results appear when an agent runs a test command.'
            : 'Reading the history…'}
        </PanelEmpty>
      ) : (
        <BarChart
          categories={categories}
          series={SERIES}
          integer
          height={124}
          minLabelPx={spec.unit === 'hour' ? 30 : 26}
          label={`Test runs per ${spec.unit}, ${period.toLowerCase()}: ${q.runs} in all, ${q.failedRuns} failed`}
          valueFormat={(n) => String(n)}
        />
      )}
      <div className="mod-list-block">
        <h3>Turns that went wrong</h3>
        {q.recentErrors.length === 0 ? (
          <p className="mod-empty-small">No turn failed in this period.</p>
        ) : (
          <ul className="mod-links">
            {q.recentErrors.slice(0, 4).map((t) => {
              const body = (
                <>
                  <Icon icon={XCircle} className="mod-link-icon" />
                  <span className="mod-link-main">{t.title ?? `${t.agentName}'s turn`}</span>
                  <span className="mod-link-meta">{t.error ?? t.agentName}</span>
                  <span className="mod-link-value">{ageText(now - finishedAt(t))}</span>
                </>
              );
              return (
                <li key={t.key}>
                  {t.title !== undefined ? (
                    <button
                      type="button"
                      className="mod-link"
                      onClick={() => openRunView({ agentId: t.agentId, turnId: t.turnId })}
                      aria-label={`Show the run: ${t.title}, ${t.agentName}${t.error ? `, ${t.error}` : ''}`}
                    >
                      {body}
                    </button>
                  ) : (
                    <div className="mod-link" data-static="true">
                      {body}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Panel>
  );
});
