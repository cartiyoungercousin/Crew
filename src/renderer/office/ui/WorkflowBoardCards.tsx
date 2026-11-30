import type { CSSProperties, KeyboardEventHandler, PointerEventHandler } from 'react';
import { Check, CloudRain, Hand, TriangleAlert, X } from 'lucide-react';
import type { Step, WorkflowIssue } from '@shared/workflow';
import type { AlarmView } from '@shared/workflowAlarm';
import type { BoardNode } from '@shared/workflowBoardLayout';
import { kindInfo, stepAgentIds, stepSummary } from '@shared/workflowEditorModel';
import type { NodeMark, TrailState } from '@shared/workflowRunTrail';
import { triggerSentence } from '@shared/workflowTriggerOptions';
import type { Trigger } from '@shared/workflowTriggers';
import { describeCondition } from '@shared/workflowFacts';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { AgentSticker } from './AgentSticker';
import { AlarmClock } from './AlarmClock';
import { KIND_ICON } from './workflowKinds';

export interface CardContext {
  agentName: (id: string) => string | null;
  trigger: Trigger;
  alarm: AlarmView;
  ringing: boolean;
  runAgentOf: (stepId: string) => string | null;
  colorOf: (agentId: string) => string | null;
}

export interface CardProps {
  node: BoardNode;
  step: Step | null;
  ctx: CardContext;
  selected: boolean;
  issues: readonly WorkflowIssue[];
  mark?: NodeMark;
  trail?: TrailState | null;
  /** In a run: this card is not on the path taken */
  dim?: boolean;
  dropOver?: boolean;
  lifted?: boolean;
  readOnly: boolean;
  onPointerDown?: PointerEventHandler<HTMLElement>;
  onClick?: () => void;
  onKeyDown?: KeyboardEventHandler<HTMLElement>;
}

// A small tilt that is the same every time for the same card (paper pinned by hand, never perfectly
// straight).
export function tiltFor(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 997;
  return ((h % 9) - 4) * 0.35;
}

const STAMP_TEXT: Record<Exclude<NodeMark, 'waiting' | 'running'>, string> = {
  done: 'Done',
  failed: 'Failed',
  skipped: 'Skipped',
  waiting_owner: 'Your turn',
};

// The rubber stamp on a finished card: done, failed or skipped (and "Your turn" while a gate
// waits).
export function Stamp({ mark }: { mark: NodeMark | undefined }) {
  if (!mark || mark === 'waiting' || mark === 'running') return null;
  return (
    <span className="wfb-stamp" data-mark={mark} aria-label={STAMP_TEXT[mark]}>
      {mark === 'done' && <Icon icon={Check} stroke={3} />}
      {mark === 'failed' && <Icon icon={X} stroke={3} />}
      {mark === 'waiting_owner' && <Icon icon={Hand} stroke={3} />}
      {STAMP_TEXT[mark]}
    </span>
  );
}

function Stickers({ ids }: { ids: string[] }) {
  if (ids.length === 0) return null;
  const shown = ids.slice(0, 3);
  return (
    <span className="wfb-card-stickers">
      {shown.map((id, i) => (
        <AgentSticker key={`${id}-${i}`} agentId={id} size={34} />
      ))}
      {ids.length > shown.length && <span className="wfb-more">+{ids.length - shown.length}</span>}
    </span>
  );
}

function EmptySticker() {
  return (
    <span className="wfb-empty-sticker" aria-hidden="true">
      ?
    </span>
  );
}

export function BoardCard(props: CardProps) {
  const { node, step, ctx, selected, issues, mark, dim, dropOver, lifted, readOnly } = props;
  const errors = issues.filter((i) => i.severity === 'error').length;
  const style: CSSProperties = {
    left: node.x,
    top: node.y,
    width: node.w,
    height: node.h,
    ['--tilt' as string]: `${tiltFor(node.id)}deg`,
  };
  const common = {
    className: 'wfb-node',
    style,
    'data-node': node.id,
    'data-kind': node.kind,
    'data-mark': mark,
    'data-selected': selected || undefined,
    'data-invalid': errors > 0 || undefined,
    'data-dim': dim || undefined,
    'data-drop': dropOver || undefined,
    'data-lifted': lifted || undefined,
    'data-readonly': readOnly || undefined,
    onPointerDown: props.onPointerDown,
    onClick: props.onClick,
    onKeyDown: props.onKeyDown,
  } as const;

  if (node.kind === 'join') {
    return <span className="wfb-join" style={style} data-node={node.id} aria-hidden="true" />;
  }

  if (node.kind === 'slot') {
    return (
      <div
        {...common}
        className="wfb-node wfb-slot"
        role="button"
        tabIndex={-1}
        aria-label="An empty place. Drop a card here."
      >
        <span>Drop a card here</span>
      </div>
    );
  }

  if (node.kind === 'trigger') {
    return (
      <div
        {...common}
        className="wfb-node wfb-card wfb-trigger"
        tabIndex={0}
        role="button"
        aria-label="Starts when"
      >
        <span className="wfb-pin" aria-hidden="true" />
        <span className="wfb-card-kind">Starts when</span>
        <strong className="wfb-card-title">
          {ctx.trigger.kind === 'manual' ? 'You press Run' : triggerSentence(ctx.trigger)}
        </strong>
        {ctx.alarm.state !== 'none' && (
          <span className="wfb-clip">
            <AlarmClock alarm={ctx.alarm} size={46} ringing={ctx.ringing} />
          </span>
        )}
        <Stamp mark={mark} />
      </div>
    );
  }

  if (!step) return null;
  const info = kindInfo(step.kind);
  const agentIds = stepAgentIds(step);
  // A fan-out shows its lanes as faces, so its line of text only counts them.
  const summary =
    step.kind === 'fanout'
      ? `${step.lanes.length} agents, one lane each`
      : stepSummary(step, { agentName: ctx.agentName });
  const magnetId = ctx.runAgentOf(step.id) ?? agentIds[0] ?? null;
  const accent = ctx.colorOf(agentIds[0] ?? '');
  if (accent) (style as Record<string, unknown>)['--accent'] = accent;

  if (node.kind === 'condition' && step.kind === 'condition') {
    return (
      <div
        {...common}
        className="wfb-node wfb-diamond"
        tabIndex={0}
        role="button"
        aria-label={`Condition: ${describeCondition(step.when)}`}
      >
        <span className="wfb-diamond-shape" aria-hidden="true" />
        <span className="wfb-diamond-text">
          <Icon icon={KIND_ICON.condition} />
          <span>{describeCondition(step.when)}</span>
        </span>
        <Stamp mark={mark} />
        {errors > 0 && <IssueBadge issues={issues} />}
      </div>
    );
  }

  if (node.kind === 'loop' && step.kind === 'loop') {
    return (
      <div
        {...common}
        className="wfb-node wfb-loop"
        tabIndex={0}
        role="button"
        aria-label={`Loop, up to ${step.max} times`}
      >
        <span className="wfb-loop-head">
          <span className="wfb-loop-tag">
            <Icon icon={KIND_ICON.loop} /> Repeat up to {step.max}
          </span>
          <span className="wfb-loop-until">until {describeCondition(step.until)}</span>
        </span>
        <Stamp mark={mark} />
        {errors > 0 && <IssueBadge issues={issues} />}
      </div>
    );
  }

  const stack = node.kind === 'fanout' ? Math.min(4, node.stack ?? 2) : 0;
  return (
    <div
      {...common}
      className={`wfb-node wfb-card${stack > 0 ? ' wfb-fanout' : ''}`}
      tabIndex={0}
      role="button"
      aria-label={`${info.label}: ${summary}`}
    >
      {Array.from({ length: stack - 1 }).map((_, i) => (
        <span
          key={i}
          className="wfb-copy"
          style={{ ['--i' as string]: i + 1 } as CSSProperties}
          aria-hidden="true"
        />
      ))}
      <span className="wfb-pin" aria-hidden="true" />
      {step.kind === 'agent' || step.kind === 'fanout' ? (
        agentIds.length > 0 ? (
          <Stickers ids={agentIds} />
        ) : (
          <EmptySticker />
        )
      ) : null}
      <span className="wfb-card-kind">
        <Icon icon={KIND_ICON[step.kind]} />
        {info.label}
        {node.position !== null && <span className="wfb-num">{node.position + 1}</span>}
      </span>
      <strong className="wfb-card-title" title={summary}>
        {summary}
      </strong>
      {step.kind === 'stage' && <span className="wfb-card-note">Always behind a gate</span>}
      <Stamp mark={mark} />
      {mark === 'running' && magnetId !== null && (
        <span className="wfb-magnet" aria-label="The agent working on this card">
          <AgentSticker agentId={magnetId} size={30} />
        </span>
      )}
      {errors > 0 && <IssueBadge issues={issues} />}
    </div>
  );
}

function IssueBadge({ issues }: { issues: readonly WorkflowIssue[] }) {
  return (
    <span className="wfb-issue" {...tip(issues.map((i) => i.message).join(' '))}>
      <Icon icon={TriangleAlert} />
    </span>
  );
}

export function RainCloud() {
  return (
    <span className="wfb-raincloud" role="img" aria-label="This run did not finish">
      <Icon icon={CloudRain} size="lg" />
    </span>
  );
}
