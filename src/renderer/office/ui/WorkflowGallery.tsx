import { useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { flattenSteps, worstCaseTurns, type Workflow } from '@shared/workflow';
import { routePreview } from '@shared/workflowEditorModel';
import { WORKFLOW_TEMPLATES, type WorkflowTemplate } from '@shared/workflowGallery';
import { describeSchedule, describeTrigger } from '@shared/workflowTriggers';
import { roomName } from '@shared/workflowPreview';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { useOwnAgents } from '../../shared/useAgents';
import { ErrorNote } from './ErrorNote';
import { errorMessage } from './format';
import { Select } from './Select';
import { KIND_ICON } from './workflowKinds';

export function budgetText(template: WorkflowTemplate): string {
  if (template.zeroTurn) return 'Zero turns: it only watches and tells you';
  const run = `${template.budget.perRun} ${template.budget.perRun === 1 ? 'turn' : 'turns'} a run`;
  return template.budget.perDay === null
    ? `${run}, you start it`
    : `${run}, ${template.budget.perDay} a day`;
}

/** The trigger in friendly words, schedules included ("Weekdays at 9:00") */
export function templateTrigger(template: WorkflowTemplate): string {
  return template.trigger.kind === 'schedule'
    ? describeSchedule(template.trigger.cron)
    : describeTrigger(template.trigger);
}

export function WorkflowGallery({
  onInstalled,
  onBack,
  variant = 'board',
}: {
  onInstalled: (workflow: Workflow) => void;
  onBack?: () => void;
  variant?: 'board' | 'panel';
}) {
  const agents = useOwnAgents();
  const [picked, setPicked] = useState<WorkflowTemplate | null>(null);
  const [room, setRoom] = useState('');
  const [assign, setAssign] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rooms = useMemo(() => {
    const seen = new Map<string, string>();
    for (const a of agents)
      if (!seen.has(a.config.workspacePath))
        seen.set(a.config.workspacePath, roomName(a.config.workspacePath));
    return [...seen.entries()].map(([path, name]) => ({ path, name }));
  }, [agents]);
  // The agents of a room first, then everyone else: roles go to different agents when there are
  // enough
  const inRoom = (path: string) => [
    ...agents.filter((a) => a.config.workspacePath === path),
    ...agents.filter((a) => a.config.workspacePath !== path),
  ];

  const choose = (t: WorkflowTemplate) => {
    const path = rooms[0]?.path ?? '';
    const pool = inRoom(path);
    setPicked(t);
    setRoom(path);
    setError(null);
    // Spread the roles over the room's agents, so two roles are two different agents when there are
    // two
    setAssign(
      Object.fromEntries(
        t.roles.map((r, i) => [r.id, [pool[i % Math.max(1, pool.length)]?.config.id ?? '']]),
      ),
    );
  };

  const install = async () => {
    if (!picked) return;
    setBusy(true);
    setError(null);
    try {
      const result = await window.crew.installWorkflowTemplate(picked.id, assign, room);
      if (result.ok) {
        setPicked(null);
        onInstalled(result.workflow);
      } else setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (picked) {
    const pool = inRoom(room);
    return (
      <div className="wfg-install" data-testid="template-install">
        <h3>{picked.name}</h3>
        <p className="muted">{picked.summary}</p>
        <ol className="wfg-route" aria-label="Steps">
          {routePreview(picked.steps).map((s, i) => (
            <li key={`${s.stepId}-${i}`} className="wfg-stop" data-kind={s.kind} {...tip(s.label)}>
              <Icon icon={KIND_ICON[s.kind]} />
              {s.inside.length > 0 && <span className="wfg-inside">{s.inside.length}</span>}
            </li>
          ))}
        </ol>
        <dl className="wfg-facts">
          <div>
            <dt>Starts</dt>
            <dd>{templateTrigger(picked)}</dd>
          </div>
          <div>
            <dt>Budget</dt>
            <dd>{budgetText(picked)}</dd>
          </div>
        </dl>
        {rooms.length > 1 && (
          <label className="wf-field wfe-field">
            <span className="wfe-label">Room</span>
            <Select
              value={room}
              onChange={(e) => {
                const path = e.target.value;
                const next = inRoom(path);
                setRoom(path);
                setAssign(
                  Object.fromEntries(
                    picked.roles.map((r, i) => [
                      r.id,
                      [next[i % Math.max(1, next.length)]?.config.id ?? ''],
                    ]),
                  ),
                );
              }}
              aria-label="Room"
            >
              {rooms.map((r) => (
                <option key={r.path} value={r.path}>
                  {r.name}
                </option>
              ))}
            </Select>
          </label>
        )}
        {picked.roles.map((r) => (
          <label key={r.id} className="wf-field wfe-field">
            <span className="wfe-label">{r.label}</span>
            <span className="wfe-hint">{r.hint}</span>
            <Select
              value={assign[r.id]?.[0] ?? ''}
              onChange={(e) => setAssign((a) => ({ ...a, [r.id]: [e.target.value] }))}
              aria-label={r.label}
            >
              {pool.map((a) => (
                <option key={a.config.id} value={a.config.id}>
                  {a.config.name} ({a.config.role})
                  {a.config.workspacePath === room ? '' : ', another room'}
                </option>
              ))}
            </Select>
          </label>
        ))}
        <p className="wfe-hint">
          It installs disarmed. Arming is its own step, with a budget you set.
        </p>
        {picked.needs.length > 0 && (
          <p className="wfe-warn">
            This one needs {picked.needs.includes('github') ? 'the GitHub integration' : 'rooms'},
            which is not available yet. You can install and edit it, but not run or arm it until
            then.
          </p>
        )}
        {error && <ErrorNote error={error} />}
        <div className="wf-actions">
          <button
            type="button"
            className="secondary"
            onClick={() => setPicked(null)}
            disabled={busy}
          >
            Back
          </button>
          <button
            type="button"
            onClick={() => void install()}
            disabled={busy || agents.length === 0}
          >
            {busy ? 'Installing…' : 'Install'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`wfg wfg-${variant}`} data-testid="template-gallery">
      <ul className="wfg-grid">
        {WORKFLOW_TEMPLATES.map((t) => {
          const stops = routePreview(t.steps);
          const turns = worstCaseTurns(t.steps);
          return (
            <li key={t.id} className="wfg-card" data-zero={t.zeroTurn || undefined}>
              <strong className="wfg-name">{t.name}</strong>
              <span className="wfg-summary">{t.summary}</span>
              <ol className="wfg-route" aria-label="Steps">
                {stops.map((s, i) => (
                  <li
                    key={`${s.stepId}-${i}`}
                    className="wfg-stop"
                    data-kind={s.kind}
                    {...tip(s.label)}
                  >
                    <Icon icon={KIND_ICON[s.kind]} />
                    {s.inside.length > 0 && <span className="wfg-inside">{s.inside.length}</span>}
                  </li>
                ))}
              </ol>
              <dl className="wfg-facts">
                <div>
                  <dt>Starts</dt>
                  <dd>{templateTrigger(t)}</dd>
                </div>
                <div>
                  <dt>Budget</dt>
                  <dd>{budgetText(t)}</dd>
                </div>
                <div>
                  <dt>Steps</dt>
                  <dd>
                    {flattenSteps(t.steps).length}, worst case {turns}{' '}
                    {turns === 1 ? 'turn' : 'turns'}
                  </dd>
                </div>
              </dl>
              {t.needs.length > 0 && (
                <span className="wfg-needs">
                  Needs {t.needs.includes('github') ? 'GitHub' : 'rooms'}
                </span>
              )}
              <button
                type="button"
                className="compact wfg-install-button"
                onClick={() => choose(t)}
                disabled={agents.length === 0}
              >
                Install <Icon icon={ArrowRight} />
              </button>
            </li>
          );
        })}
      </ul>
      {onBack && (
        <button type="button" className="secondary compact" onClick={onBack}>
          Back
        </button>
      )}
    </div>
  );
}
