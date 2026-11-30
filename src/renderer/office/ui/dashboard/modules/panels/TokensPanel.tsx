import { memo, useMemo, useState } from 'react';
import { leaders, type Leader } from '@shared/dashModules/aggregates';
import { reportedNote, tokenText } from '@shared/dashModules/format';
import { PERIOD_TEXT } from '@shared/dashModules/prefs';
import { BarChart, type BarCategory, type BarSeries } from '../charts/BarChart';
import { ChartLegend } from '../charts/ChartParts';
import { useProjectOf } from '../data/groups';
import { useDirectory } from '../data/live';
import { useModuleStats } from '../data/stats';
import { bucketTitle, coverNote } from '../modulesText';
import { Panel, PanelEmpty, type PanelLayout } from '../Panel';

const SERIES: readonly BarSeries[] = [
  { key: 'fresh', label: 'New input', fill: '1' },
  { key: 'output', label: 'Output', fill: '2' },
  { key: 'cached', label: 'Cached reads', fill: 'cache' },
];

function Board({ rows, empty }: { rows: readonly (Leader & { tag?: string })[]; empty: string }) {
  const max = rows.reduce((m, r) => Math.max(m, r.tokens ?? 0), 0);
  return (
    <div className="mod-board">
      {rows.length === 0 ? (
        <p className="mod-empty-small">{empty}</p>
      ) : (
        <ol>
          {rows.map((r) => (
            <li key={r.id} data-dim={r.tokens === null ? 'true' : undefined}>
              <span className="mod-board-name">
                {r.name}
                {r.tag && <span className="mod-tag">{r.tag}</span>}
              </span>
              <span className="mod-board-bar" aria-hidden="true">
                <span
                  style={{
                    width:
                      max > 0 && r.tokens !== null ? `${Math.max(2, (r.tokens / max) * 100)}%` : 0,
                  }}
                />
              </span>
              <span className="mod-board-value">{tokenText(r.tokens)}</span>
              <span
                className="mod-board-note"
                title={`${r.measured} of ${r.turns} turns reported their tokens`}
              >
                {r.measured < r.turns ? `${r.measured} of ${r.turns} turns` : ''}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export const TokensPanel = memo(function TokensPanel(layout: PanelLayout) {
  const [by, setBy] = useState<'agent' | 'project'>('agent');
  const { stats, turns, horizon, loaded } = useModuleStats();
  const directory = useDirectory();
  const projectOf = useProjectOf();
  const { tokens: t, spec } = stats;
  const period = PERIOD_TEXT[spec.period].long;

  const categories: BarCategory[] = t.buckets.map((b) => ({
    label: b.label,
    title: bucketTitle(b, spec.unit),
    values: [b.fresh, b.output, b.cached],
    future: b.future,
    note: b.turns > 0 ? reportedNote(b.measured, b.turns) : null,
  }));

  const agents = useMemo(
    () =>
      leaders(
        turns,
        spec,
        (x) => ({ id: x.agentId, name: directory.get(x.agentId)?.name ?? x.agentName }),
        4,
      ).map((l) => {
        const engine = directory.get(l.id)?.engine;
        // a terminal session's name already says so: no second tag
        return {
          ...l,
          tag: engine && !l.name.toLowerCase().includes(engine.toLowerCase()) ? engine : undefined,
        };
      }),
    [turns, spec, directory],
  );
  const projects = useMemo(
    () =>
      leaders(
        turns,
        spec,
        (x) => {
          const id = projectOf.id(x);
          return { id, name: projectOf.name(id) };
        },
        4,
      ),
    [turns, spec, projectOf],
  );

  return (
    <Panel
      id="tokens"
      title="Tokens"
      period={period}
      note={t.turns > 0 ? reportedNote(t.measured, t.turns) : coverNote(spec.from, horizon)}
      {...layout}
    >
      <div className="mod-kpis">
        <div className="mod-kpi">
          <span className="mod-kpi-value" data-dim={t.total === null ? 'true' : undefined}>
            {tokenText(t.total)}
          </span>
          <span className="mod-kpi-label">tokens</span>
        </div>
        <ChartLegend
          items={[
            {
              label: 'New input',
              fill: '1',
              value: t.total === null ? undefined : tokenText(t.fresh),
            },
            {
              label: 'Output',
              fill: '2',
              value: t.total === null ? undefined : tokenText(t.output),
            },
            {
              label: 'Cached reads',
              fill: 'cache',
              value: t.total === null ? undefined : tokenText(t.cached),
            },
          ]}
        />
      </div>
      {t.total === null ? (
        <PanelEmpty loading={!loaded}>
          {!loaded
            ? 'Reading the history…'
            : t.turns === 0
              ? 'No turns in this period.'
              : 'No turn in this period reported its tokens. Older terminal turns and some tools report none.'}
        </PanelEmpty>
      ) : (
        <>
          <BarChart
            categories={categories}
            series={SERIES}
            height={128}
            yFormat={tokenText}
            valueFormat={tokenText}
            minLabelPx={spec.unit === 'hour' ? 30 : 26}
            label={`Tokens used per ${spec.unit}, ${period.toLowerCase()}: ${tokenText(t.total)}. ${reportedNote(t.measured, t.turns)}`}
          />
          <div className="mod-list-block mod-board-wrap">
            <div className="mod-board-head">
              <h3>Who used them</h3>
              <div className="mod-seg" role="group" aria-label="Group by">
                <button type="button" aria-pressed={by === 'agent'} onClick={() => setBy('agent')}>
                  Agents
                </button>
                <button
                  type="button"
                  aria-pressed={by === 'project'}
                  onClick={() => setBy('project')}
                >
                  Projects
                </button>
              </div>
            </div>
            {by === 'agent' ? (
              <Board rows={agents} empty="No agents in this period" />
            ) : (
              <Board rows={projects} empty="No projects in this period" />
            )}
          </div>
        </>
      )}
    </Panel>
  );
});
