import { memo, useMemo } from 'react';
import { percentText, tokenText } from '@shared/dashModules/format';
import { engineStats, type EngineRow } from '@shared/dashModules/metrics';
import { engineIdText } from '@shared/dashModules/metricText';
import { PERIOD_TEXT } from '@shared/dashModules/prefs';
import { durationText } from '@shared/updateBoard';
import { ChartLegend, Meter, type Fill } from '../charts/ChartParts';
import { useDirectory } from '../data/live';
import { useModuleStats } from '../data/stats';
import { coverNote } from '../modulesText';
import { Panel, PanelEmpty, type PanelLayout } from '../Panel';

const FILLS: readonly Fill[] = ['1', '2', '3', '4', '5'];

const INFO =
  'One row per engine, from each turn\'s record. "Usual turn" is the middle length; "Tokens a turn" is new input plus output over the turns that reported tokens; "Failed" is the share of turns that ended in an error; "Cache" is cached reads over everything the prompts carried. Different tools get different work, so read it as a description, not a ranking.';

export const EnginesPanel = memo(function EnginesPanel(layout: PanelLayout) {
  const { stats, turns, horizon, loaded } = useModuleStats();
  const directory = useDirectory();
  const { spec } = stats;
  const period = PERIOD_TEXT[spec.period].long;
  const e = useMemo(
    () =>
      engineStats(turns, spec, (t) => {
        const own = engineIdText(t.engine);
        if (own !== '') return own;
        const live = directory.get(t.agentId)?.engine ?? '';
        return live !== '' ? live : null;
      }),
    [turns, spec, directory],
  );

  const total = e.rows.reduce((n, r) => n + r.turns, 0);

  return (
    <Panel
      id="engines"
      title="Engines"
      period={period}
      note={
        e.unknown > 0
          ? `${e.unknown} older ${e.unknown === 1 ? 'turn' : 'turns'} not attributed`
          : coverNote(spec.from, horizon)
      }
      info={INFO}
      {...layout}
    >
      {e.rows.length === 0 ? (
        <PanelEmpty loading={!loaded}>
          {!loaded ? 'Reading the history…' : 'No finished turns in this period.'}
        </PanelEmpty>
      ) : (
        <>
          <table className="mod-table">
            <thead>
              <tr>
                <th scope="col">Engine</th>
                <th scope="col">Turns</th>
                <th scope="col">Usual turn</th>
                <th scope="col">Tokens a turn</th>
                <th scope="col">Failed</th>
                <th scope="col">Cache</th>
              </tr>
            </thead>
            <tbody>
              {e.rows.map((r: EngineRow) => (
                <tr key={r.id}>
                  <th scope="row">{r.id}</th>
                  <td>{r.turns}</td>
                  <td data-dim={r.medianMs === null ? 'true' : undefined}>
                    {r.medianMs === null ? '—' : durationText(r.medianMs)}
                  </td>
                  <td
                    data-dim={r.tokensPerTurn === null ? 'true' : undefined}
                    title={
                      r.tokensPerTurn === null
                        ? 'No turn reported its tokens'
                        : `${r.measured} of ${r.turns} turns reported tokens`
                    }
                  >
                    {tokenText(r.tokensPerTurn)}
                  </td>
                  <td data-tone={r.failed > 0 && r.failed / r.turns >= 0.1 ? 'fail' : undefined}>
                    {percentText(r.failed / r.turns)}
                  </td>
                  <td data-dim={r.cacheRate === null ? 'true' : undefined}>
                    {percentText(r.cacheRate)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mod-list-block">
            <h3>Share of turns</h3>
            <Meter
              label={`Share of turns by engine: ${e.rows.map((r) => `${r.id} ${percentText(r.turns / total)}`).join(', ')}`}
              segments={e.rows.map((r, i) => ({
                key: r.id,
                label: r.id,
                value: r.turns,
                fill: FILLS[i % FILLS.length]!,
              }))}
            />
            <ChartLegend
              items={e.rows.map((r, i) => ({
                label: r.id,
                fill: FILLS[i % FILLS.length]!,
                value: percentText(r.turns / total),
              }))}
            />
          </div>
          <p className="mod-fine">
            Each tool was given different work: this describes it, it does not rank them.
          </p>
        </>
      )}
    </Panel>
  );
});
