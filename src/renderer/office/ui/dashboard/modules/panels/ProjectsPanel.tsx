import { memo, useMemo } from 'react';
import { groupStats, SPARK_DAYS, type GroupStats } from '@shared/dashModules/aggregates';
import { ageText, tokenText } from '@shared/dashModules/format';
import { Sparkline } from '../charts/Sparkline';
import { useSlowNow } from '../clock';
import { useProjectOf } from '../data/groups';
import { useProjectsLive, useQueueSlice, type ProjectLive } from '../data/live';
import { useModuleStats } from '../data/stats';
import { useNav } from '../nav';
import { Panel, PanelEmpty, type PanelLayout } from '../Panel';

const NONE: GroupStats = {
  turnsToday: 0,
  turnsPeriod: 0,
  tokensToday: null,
  lastEndedAt: null,
  failingTests: 0,
  spark: new Array<number>(SPARK_DAYS).fill(0),
};

function Metric({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: 'fail' | 'warn' | 'dim';
}) {
  return (
    <div className="mod-metric" data-tone={tone}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function ProjectCard({
  project,
  stats,
  queued,
  now,
}: {
  project: ProjectLive;
  stats: GroupStats;
  queued: number;
  now: number;
}) {
  const nav = useNav();
  const first = project.agentIds[0];
  const idle = project.working === 0 && project.needsYou === 0;
  return (
    <li className="mod-card" data-needs={project.needsYou > 0 ? 'true' : undefined}>
      <div className="mod-card-head">
        <button
          type="button"
          className="mod-card-title"
          disabled={first === undefined}
          onClick={() => first !== undefined && nav.openChat(first)}
          aria-label={`${project.name}: open the chat of ${project.agents === 1 ? 'its agent' : 'the agent that needs you most'}`}
        >
          {project.name}
        </button>
        {project.needsYou > 0 && (
          <span className="mod-chip" data-tone="warn">
            {project.needsYou} need{project.needsYou === 1 ? 's' : ''} you
          </span>
        )}
      </div>
      <p className="mod-card-sub">
        {project.agents} {project.agents === 1 ? 'agent' : 'agents'}
        {' · '}
        {project.working > 0 ? `${project.working} working` : idle ? 'idle' : 'quiet'}
        {project.engines.length > 0 && ` · ${project.engines.join(', ')}`}
      </p>
      <dl className="mod-metrics">
        <Metric
          label="Turns today"
          value={String(stats.turnsToday)}
          tone={stats.turnsToday === 0 ? 'dim' : undefined}
        />
        <Metric
          label="Tokens today"
          value={tokenText(stats.tokensToday)}
          tone={stats.tokensToday === null ? 'dim' : undefined}
        />
        <Metric
          label="Last active"
          value={stats.lastEndedAt === null ? '—' : ageText(now - stats.lastEndedAt)}
          tone={stats.lastEndedAt === null ? 'dim' : undefined}
        />
        <Metric
          label="Failing tests"
          value={String(stats.failingTests)}
          tone={stats.failingTests > 0 ? 'fail' : 'dim'}
        />
        <Metric label="Queued" value={String(queued)} tone={queued === 0 ? 'dim' : 'warn'} />
      </dl>
      <div className="mod-card-spark">
        <Sparkline
          values={stats.spark}
          width={220}
          height={26}
          fill="1"
          label={`Turns per day in ${project.name}, last ${SPARK_DAYS} days`}
        />
        <span>14 days</span>
      </div>
    </li>
  );
}

export const ProjectsPanel = memo(function ProjectsPanel(layout: PanelLayout) {
  const projects = useProjectsLive();
  const queue = useQueueSlice();
  const { stats, turns } = useModuleStats();
  const projectOf = useProjectOf();
  const now = useSlowNow();
  const byProject = useMemo(
    () => groupStats(turns, (t) => projectOf.id(t), stats.spec, stats.spec.to - 1),
    [turns, stats.spec, projectOf],
  );
  const queuedOf = (p: ProjectLive): number =>
    p.agentIds.reduce((n, id) => n + (queue.byAgent.get(id) ?? 0), 0);
  return (
    <Panel
      id="projects"
      title="Projects"
      note={
        projects.length > 0
          ? `${projects.length} ${projects.length === 1 ? 'project' : 'projects'}`
          : undefined
      }
      {...layout}
    >
      {projects.length === 0 ? (
        <PanelEmpty>No projects with agents yet.</PanelEmpty>
      ) : (
        <ul className="mod-cards">
          {projects.map((p) => (
            <ProjectCard
              key={p.id}
              project={p}
              stats={byProject.get(p.id) ?? NONE}
              queued={queuedOf(p)}
              now={now}
            />
          ))}
        </ul>
      )}
    </Panel>
  );
});
