import type { CSSProperties } from 'react';
import { ArrowLeft, X } from 'lucide-react';
import type { AgentState } from '@shared/agent';
import { elapsedText } from '@shared/externalInfo';
import { helperStateWord, helperViews, type HelperView } from '@shared/helperAgents';
import { isExternalAgent } from '@shared/agent';
import { StateBadge } from '../../../shared/theme/StateBadge';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { shortStatus } from '../../../shared/copy';
import { AgentFace } from '../AgentSticker';
import { useTick } from '../dashboard/Elapsed';
import { HelperTranscriptView } from './HelperTranscriptView';
import { useHelperTranscript } from './useHelperTranscript';
import { useHelperFace } from './helperNav';

export function helperRunText(view: HelperView, now: number): string {
  const { startedAt, endedAt, state } = view.row;
  if (startedAt === undefined) return state === 'running' ? 'running' : '';
  if (state !== 'running') {
    const end = endedAt ?? now;
    return `ran ${elapsedText(startedAt, end).replace('just started', 'under a minute')}`;
  }
  return elapsedText(startedAt, now);
}

export function LeadRibbon({
  view,
  onOpenLead,
  testId,
}: {
  view: Pick<HelperView, 'leadName' | 'leadColor'>;
  onOpenLead?: () => void;
  testId?: string;
}) {
  const body = (
    <>
      <span
        className="helper-ribbon"
        style={{ '--lead': view.leadColor } as CSSProperties}
        aria-hidden="true"
      />
      <span className="helper-of-text">helper of {view.leadName}</span>
    </>
  );
  return onOpenLead ? (
    <button
      type="button"
      className="helper-of helper-of-link"
      onClick={onOpenLead}
      data-testid={testId}
      {...tip(`Open ${view.leadName}’s chat`, { side: 'bottom' })}
    >
      {body}
    </button>
  ) : (
    <span className="helper-of" data-testid={testId}>
      {body}
    </span>
  );
}

export function HelperPanel({
  lead,
  view,
  onClose,
  onOpen,
}: {
  lead: AgentState;
  view: HelperView;
  onClose: () => void;
  /** Open another agent or helper (the lead, a nested helper): an id or a helper key */
  onOpen: (id: string) => void;
}) {
  const now = useTick();
  const running = view.row.state === 'running';
  const transcript = useHelperTranscript(view.leadId, view.helperId, {
    active: true,
    intervalMs: running ? 2000 : 15_000,
  });
  const look = useHelperFace(view.key, view.helperId);
  const children = helperViews(lead, now).filter((h) => h.row.parentId === view.helperId);
  const parent = view.row.parentId
    ? (helperViews(lead).find((h) => h.helperId === view.row.parentId) ?? null)
    : null;
  const model = view.row.model ?? transcript?.model ?? null;
  const background = transcript?.background ?? [];
  const where = isExternalAgent(lead) ? 'its session' : lead.config.name;
  const doing =
    running && view.label && view.label.toLowerCase() !== 'thinking…' ? view.label : null;
  // "Running" + "Running npm test" said the word twice
  const stateWord = helperStateWord(view.row.state);
  const doingSaysState = doing !== null && doing.toLowerCase().startsWith(stateWord.toLowerCase());
  return (
    <aside
      className="chat helper-panel"
      aria-label={`${view.name}, helper of ${view.leadName}, read only`}
      style={{ '--accent': view.leadColor } as CSSProperties}
      data-testid="helper-panel"
      data-helper-key={view.key}
    >
      <header className="chat-header">
        <span className="avatar helper-avatar" aria-hidden="true">
          <AgentFace characterId={look} name={view.name} />
        </span>
        <div className="chat-title">
          <span
            className="chat-name"
            data-testid="helper-panel-name"
            {...tip(view.row.detail || view.name)}
          >
            {view.name}
          </span>
          <span className="chat-role">
            <LeadRibbon
              view={view}
              onOpenLead={() => onOpen(view.leadId)}
              testId="helper-panel-lead"
            />
            {model && (
              <>
                <span className="chat-role-sep" aria-hidden="true">
                  ·
                </span>
                <span className="helper-model">{model}</span>
              </>
            )}
          </span>
        </div>
        <button
          type="button"
          className="ghost icon-button compact"
          onClick={onClose}
          aria-label="Close"
          {...tip('Close', { side: 'bottom' })}
        >
          <Icon icon={X} />
        </button>
      </header>

      <div className="chat-status" data-state={view.visual}>
        <StateBadge visual={view.visual} size="sm" />
        <span className="chat-state" data-testid="helper-panel-state">
          {doingSaysState ? shortStatus(doing) : stateWord}
        </span>
        {doing && !doingSaysState && (
          <span className="chat-doing" {...tip(doing, { side: 'bottom' })}>
            {shortStatus(doing)}
          </span>
        )}
        <span className="chat-turns" data-testid="helper-panel-elapsed">
          {helperRunText(view, now)}
        </span>
      </div>

      <div className="helper-facts" data-testid="helper-facts">
        <button
          type="button"
          className="ghost compact helper-back"
          onClick={() => onOpen(parent ? parent.key : view.leadId)}
          data-testid="helper-back"
        >
          <Icon icon={ArrowLeft} />
          Back to {parent ? parent.name : view.leadName}
        </button>
        <dl>
          <dt>Task</dt>
          <dd data-testid="helper-task">{view.row.detail || view.name}</dd>
          <dt>Type</dt>
          <dd>
            {view.row.title}
            {view.row.background ? ' · started in the background' : ''}
          </dd>
          {view.row.startedAt !== undefined && (
            <>
              <dt>Started</dt>
              <dd>
                {new Date(view.row.startedAt).toLocaleTimeString([], {
                  hour: 'numeric',
                  minute: '2-digit',
                })}
                {running ? '' : ` · ${helperRunText(view, now)}`}
              </dd>
            </>
          )}
        </dl>
        {background.length > 0 && (
          <div className="helper-bg" data-testid="helper-background">
            <div className="muted small">Background commands ({background.length} running)</div>
            <ul>
              {background.map((b) => (
                <li key={b.id} className="small">
                  <span className="helper-dot" data-state="running" aria-hidden="true" />
                  {b.description}
                  <span className="muted"> · {elapsedText(b.startedAt, now)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {children.length > 0 && (
          <div className="helper-children" data-testid="helper-children">
            <div className="muted small">Helpers it started</div>
            <ul>
              {children.map((c) => (
                <li key={c.key}>
                  <button
                    type="button"
                    className="ghost compact helper-child"
                    onClick={() => onOpen(c.key)}
                  >
                    <span className="helper-dot" data-state={c.row.state} aria-hidden="true" />
                    {c.name}
                    <span className="muted"> · {helperStateWord(c.row.state).toLowerCase()}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="chat-body">
        <div className="helper-transcript-head muted small">What it did</div>
        <HelperTranscriptView transcript={transcript} leadName={view.leadName} />
      </div>

      <footer className="chat-input chat-input-readonly" data-testid="helper-readonly">
        <div className="readonly-next" role="note">
          <strong>Read only.</strong> A helper works for {view.leadName}; it can’t be messaged on
          its own. To steer it, talk to {view.leadName}
          {where === 'its session' ? ' in its session' : ''}.
          <button
            type="button"
            className="secondary compact helper-open-lead"
            onClick={() => onOpen(view.leadId)}
            data-testid="helper-open-lead"
          >
            Open {view.leadName}
          </button>
        </div>
      </footer>
    </aside>
  );
}
