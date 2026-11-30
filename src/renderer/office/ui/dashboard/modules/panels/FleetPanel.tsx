import { memo } from 'react';
import { Workflow } from 'lucide-react';
import { shortModel } from '@shared/sessionMonitor';
import { Icon } from '../../../../../shared/theme/Icon';
import { StateBadge } from '../../../../../shared/theme/StateBadge';
import { tip } from '../../../../../shared/theme/TooltipHost';
import { openRunView } from '../../../runview';
import { Elapsed } from '../../Elapsed';
import { HelpersDropdown } from '../../HelpersDropdown';
import { Meter } from '../charts/ChartParts';
import { useFleet, type FleetRow } from '../data/live';
import { useFlip } from '../flip';
import { useNav, rovingItem, rovingList } from '../nav';
import { Panel, PanelEmpty, type PanelLayout } from '../Panel';

function sameRow(a: { r: FleetRow }, b: { r: FleetRow }): boolean {
  const x = a.r;
  const y = b.r;
  return (
    x.id === y.id &&
    x.name === y.name &&
    x.color === y.color &&
    x.roomName === y.roomName &&
    x.engine === y.engine &&
    x.model === y.model &&
    x.status === y.status &&
    x.visual === y.visual &&
    x.activity === y.activity &&
    x.since === y.since &&
    x.turnStartedAt === y.turnStartedAt &&
    x.steps?.done === y.steps?.done &&
    x.steps?.total === y.steps?.total &&
    x.turnsToday === y.turnsToday &&
    JSON.stringify(x.helpers) === JSON.stringify(y.helpers)
  );
}

// One agent's line: a button over the whole row (open the chat), plus a small Run link for the
// mouse.
const FleetLine = memo(function FleetLine({ r, index }: { r: FleetRow; index: number }) {
  const nav = useNav();
  const roving = rovingItem(index);
  const clock = r.bucket === 1 ? (r.turnStartedAt ?? r.since) : r.since;
  return (
    <li className="mod-frow-wrap" data-flip={r.id}>
      <button
        type="button"
        className="mod-frow"
        data-status={r.status}
        {...roving}
        onClick={() => nav.openChat(r.id)}
        onKeyDown={(e) => {
          if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault();
            openRunView({ agentId: r.id });
          }
        }}
        aria-label={`${r.name}, ${r.statusText}. ${r.activity}. In ${r.roomName}${r.engine ? `, on ${r.engine}` : ''}. Opens the chat; press R for its latest run.`}
      >
        <span className="mod-fstate">
          <StateBadge visual={r.visual} />
          <span>{r.statusText}</span>
        </span>
        <span className="mod-fname">
          <i className="mod-dot" style={{ background: r.color }} aria-hidden="true" />
          <strong>{r.name}</strong>
          {r.terminal && <span className="mod-tag">Terminal</span>}
        </span>
        <span className="mod-fproj">{r.roomName}</span>
        <span className="mod-feng" {...(r.model ? tip(shortModel(r.model)) : {})}>
          {r.engine}
        </span>
        <span className="mod-fnow">
          <span className="mod-fnow-text">{r.activity}</span>
          {r.steps && (
            <span className="mod-steps" {...tip('Steps of its own plan done')}>
              {r.steps.done}/{r.steps.total}
            </span>
          )}
        </span>
        <span className="mod-ftime">
          <Elapsed since={clock} />
        </span>
      </button>
      <button
        type="button"
        className="ghost compact mod-frun"
        tabIndex={-1}
        aria-label={`Show ${r.name}'s latest run`}
        onClick={() => openRunView({ agentId: r.id })}
        {...tip("Show this agent's latest run", { side: 'left' })}
      >
        <Icon icon={Workflow} />
      </button>
      <HelpersDropdown
        className="mod-fhelpers"
        agentId={r.id}
        agentName={r.name}
        helpers={r.helpers}
        openChat={nav.openChat}
      />
    </li>
  );
}, sameRow);

export const FleetPanel = memo(function FleetPanel(layout: PanelLayout) {
  const { rows, counts } = useFleet();
  const list = useFlip<HTMLUListElement>(rows.map((r) => r.id).join(','));
  const summary = `${counts.working} working, ${counts.waiting} waiting for you, ${counts.errors} in error, ${counts.idle} idle`;
  return (
    <Panel
      id="fleet"
      title="Fleet"
      note={
        counts.agents > 0
          ? `${counts.agents} ${counts.agents === 1 ? 'agent' : 'agents'}`
          : undefined
      }
      {...layout}
    >
      {rows.length === 0 ? (
        <PanelEmpty>No agents yet. Hire one, or start a project, and it appears here.</PanelEmpty>
      ) : (
        <>
          <div className="mod-fleet-top">
            <ul className="mod-counts" aria-label={summary}>
              <li data-k="working">
                <span className="vz-swatch f-1" />
                <strong>{counts.working}</strong> working
              </li>
              <li data-k="waiting">
                <span className="vz-swatch f-warn" />
                <strong>{counts.waiting}</strong> waiting for you
              </li>
              <li data-k="errors">
                <span className="vz-swatch f-fail" data-hatch="true" />
                <strong>{counts.errors}</strong> in error
              </li>
              <li data-k="idle">
                <span className="vz-swatch f-stop" />
                <strong>{counts.idle}</strong> idle
              </li>
            </ul>
            <Meter
              label={summary}
              segments={[
                { key: 'working', label: 'Working', value: counts.working, fill: '1' },
                { key: 'waiting', label: 'Waiting for you', value: counts.waiting, fill: 'warn' },
                { key: 'errors', label: 'In error', value: counts.errors, fill: 'fail' },
                { key: 'idle', label: 'Idle', value: counts.idle, fill: 'stop' },
              ]}
            />
          </div>
          <div className="mod-fcols" aria-hidden="true">
            <span>State</span>
            <span>Agent</span>
            <span>Project</span>
            <span>Engine</span>
            <span>Doing now</span>
            <span>For</span>
          </div>
          <ul className="mod-flist" ref={list} {...rovingList} aria-label="Agents">
            {rows.map((r, i) => (
              <FleetLine key={r.id} r={r} index={i} />
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
});
