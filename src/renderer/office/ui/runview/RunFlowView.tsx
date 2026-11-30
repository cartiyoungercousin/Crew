import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { ArrowLeft, ArrowRight, ArrowDown, Download, History, Play } from 'lucide-react';
import { usageLine } from '@shared/updateBoard';
import { compactTokens } from '@shared/monitor';
import { buildRunFlow, formatSpan, outcomeText, type FlowNode } from '@shared/runGraph';
import { layoutRun, type Orientation } from '@shared/runLayout';
import { summarizeRun } from '@shared/runRecord';
import {
  delayAfter,
  frameOf,
  initialReplay,
  replayFrames,
  replayReducer,
  shownAt,
} from '@shared/runReplay';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { useAgents } from '../../../shared/useAgents';
import { useReviews } from '../../../shared/utilityStores';
import { openScreen } from '../screens/screenState';
import { jumpToChatMessage } from './chatJump';
import { RunCanvas, type RunCanvasHandle } from './RunCanvas';
import { RunInspector } from './RunInspector';
import { RunReplayBar } from './RunReplayBar';
import { OUTCOME_ICON } from './runIcons';
import { inspectNode, type InspectorAction } from './inspectorModel';
import { closeRunView } from './runViewState';
import { openHistoryExport } from '../historyExport/exportState';
import { useRunTurn } from './useRunData';
import { EngineChip } from '../EngineChip';

const ORIENTATION_KEY = 'crew.runview.orientation';

function readOrientation(): Orientation {
  try {
    return localStorage.getItem(ORIENTATION_KEY) === 'right' ? 'right' : 'down';
  } catch {
    return 'down';
  }
}

const clock = (ts: number): string =>
  new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });

interface Props {
  agentId: string;
  turnId: string | null;
  fromHistory: boolean;
  onBack: () => void;
  onOpenChat: (agentId: string) => void;
}

/** One turn as a flowchart, with the step inspector and the replay */
export function RunFlowView({ agentId, turnId, fromHistory, onBack, onOpenChat }: Props) {
  const { turn, loading, now } = useRunTurn(agentId, turnId);
  const agents = useAgents();
  const reviews = useReviews();
  const [orientation, setOrientation] = useState<Orientation>(readOrientation);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [replayOn, setReplayOn] = useState(false);
  const [follow, setFollow] = useState(true);
  const canvas = useRef<RunCanvasHandle>(null);

  const agent = agents.find((a) => a.config.id === agentId) ?? null;
  const running = turn?.outcome === 'running';

  const flow = useMemo(
    () => (turn ? buildRunFlow(turn, { expanded, now }) : null),
    [turn, expanded, now],
  );
  const layout = useMemo(() => (flow ? layoutRun(flow, orientation) : null), [flow, orientation]);
  const frames = useMemo(() => (flow ? replayFrames(flow) : []), [flow]);

  const [replay, dispatch] = useReducer(
    (state: typeof initialReplay, action: Parameters<typeof replayReducer>[1]) =>
      replayReducer(state, action, frames.length),
    initialReplay,
  );

  // The replay's timer: wait for the squeezed gap to the next step, then move on.
  useEffect(() => {
    if (!replayOn || !replay.playing) return;
    const wait = delayAfter(frames, replay.index, replay.speed);
    if (wait === 0) {
      dispatch({ type: 'tick' });
      return;
    }
    const id = window.setTimeout(() => dispatch({ type: 'tick' }), wait);
    return () => window.clearTimeout(id);
  }, [replayOn, replay.playing, replay.index, replay.speed, frames]);

  const frameId = replayOn ? (frames[replay.index]?.id ?? null) : null;

  const shown = useMemo(
    () => (replayOn ? shownAt(frames, replay.index) : null),
    [replayOn, frames, replay.index],
  );

  // A running turn keeps its latest step in view until the user moves the picture
  const nodeCount = layout?.nodes.length ?? 0;
  const lastNodeId = layout?.nodes[layout.nodes.length - 1]?.node.id ?? null;
  const reveal = useMemo(
    () => (running && follow && lastNodeId !== null ? { id: lastNodeId, nonce: nodeCount } : null),
    [running, follow, lastNodeId, nodeCount],
  );

  const setDirection = (next: Orientation) => {
    setOrientation(next);
    try {
      localStorage.setItem(ORIENTATION_KEY, next);
    } catch {
      // the choice just is not remembered
    }
  };

  // Picking a node: while replaying that jumps the replay to it, otherwise it is just the picked
  // node
  const select = useCallback(
    (id: string | null) => {
      if (replayOn && id !== null) {
        const at = frameOf(frames, id);
        if (at >= 0) {
          dispatch({ type: 'seek', index: at });
          return;
        }
      }
      setSelectedId(id);
    },
    [replayOn, frames],
  );

  // A step picked out of the inspector's list: open the run it is folded into if it is, then pick
  // it.
  const pickStep = useCallback(
    (stepId: string) => {
      if (!flow) return;
      if (flow.nodes.has(stepId)) {
        select(stepId);
        return;
      }
      const group = [...flow.nodes.values()].find((n) => n.members?.includes(stepId));
      if (group) {
        setExpanded((prev) => new Set(prev).add(group.id));
        setSelectedId(stepId);
      }
    },
    [flow, select],
  );

  const toggleGroup = useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const activate = useCallback(
    (id: string) => {
      const node = flow?.nodes.get(id);
      if (node?.kind === 'group') toggleGroup(id);
    },
    [flow, toggleGroup],
  );

  const review = turn
    ? (reviews.find((r) => r.agentId === turn.agentId && r.turnId === turn.turnId) ?? null)
    : null;
  const pickedId = frameId ?? selectedId;
  const selected: FlowNode | null = pickedId && flow ? (flow.nodes.get(pickedId) ?? null) : null;

  const model = useMemo(
    () =>
      flow
        ? inspectNode(flow, selected ?? flow.end, {
            agentName: agent?.config.name ?? flow.turn.agentName,
            hasReview: review !== null,
            expanded,
            clock,
          })
        : null,
    [flow, selected, agent, review, expanded],
  );

  const act = (action: InspectorAction) => {
    if (!turn) return;
    switch (action.kind) {
      case 'chat':
        onOpenChat(turn.agentId);
        jumpToChatMessage(turn.turnId, action.which, action.nth);
        break;
      case 'review':
        if (review) {
          closeRunView();
          openScreen('reviews', { reviewId: review.id });
        }
        break;
      case 'expand':
        toggleGroup(action.groupId);
        break;
      default:
    }
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest('input, select, textarea')) return;
    if (replayOn) {
      if (event.key === ' ' && !target.closest('button')) {
        event.preventDefault();
        dispatch({ type: 'toggle' });
      } else if (event.key === ',') {
        dispatch({ type: 'step', by: -1 });
      } else if (event.key === '.') {
        dispatch({ type: 'step', by: 1 });
      } else if (event.key === 'Escape') {
        event.preventDefault();
        setReplayOn(false);
        dispatch({ type: 'pause' });
      }
    }
  };

  const startReplay = () => {
    setReplayOn(true);
    dispatch({ type: 'restart' });
    setFollow(false);
  };

  if (!turn || !flow || !layout || !model) {
    return (
      <div className="run-view">
        <p className="run-empty">
          {loading
            ? 'Opening the run…'
            : 'This turn is not recorded (or is no longer kept). Turns are kept for 30 days.'}
        </p>
        {fromHistory && (
          <div className="run-empty-actions">
            <button type="button" className="secondary compact" onClick={onBack}>
              Back to the history
            </button>
          </div>
        )}
      </div>
    );
  }

  const sum = summarizeRun(turn, now);
  const OutcomeGlyph = OUTCOME_ICON[turn.outcome];
  // what the turn used, from the usage the CLI reported when it ended (a terminal turn with none
  // recorded: a dash)
  const usage = usageLine(turn);
  const tokenText = usage ?? (turn.terminal && turn.outcome !== 'running' ? 'tokens: —' : null);
  const tokenTip = turn.usage
    ? `${compactTokens(turn.usage.input + turn.usage.cacheWrite)} new in · ${compactTokens(turn.usage.cacheRead)} cached · ${compactTokens(turn.usage.output)} out`
    : 'No token figures were recorded for this turn (an older turn, or one stopped before its tokens were read)';
  const accent = agent?.config.color ?? 'var(--accent-fallback)';

  return (
    <div className="run-view" onKeyDown={onKeyDown} style={{ '--accent': accent } as CSSProperties}>
      <div className="run-bar">
        {fromHistory && (
          <button
            type="button"
            className="ghost icon-button compact"
            aria-label="Back to the history"
            onClick={onBack}
            {...tip('Back to the history')}
          >
            <Icon icon={ArrowLeft} />
          </button>
        )}
        <span className="run-dot" aria-hidden="true" />
        <div className="run-bar-title">
          <div className="run-bar-line">
            <strong className="run-name">{agent?.config.name ?? turn.agentName}</strong>
            {agent && (
              <EngineChip config={agent.config} model={agent.model ?? agent.config.model} />
            )}
            <span className="run-turn-title">{turn.title}</span>
          </div>
          <div className="run-bar-facts">
            <span className="run-outcome" data-outcome={turn.outcome}>
              <Icon icon={OutcomeGlyph} />
              {outcomeText(turn.outcome)}
            </span>
            <span className="run-bar-meta">
              {clock(turn.startedAt)} · {formatSpan(sum.durationMs)} · {sum.toolCount}{' '}
              {sum.toolCount === 1 ? 'step' : 'steps'}
              {sum.helperCount > 0
                ? ` · ${sum.helperCount} ${sum.helperCount === 1 ? 'helper' : 'helpers'}`
                : ''}
              {sum.failedCount > 0 ? ` · ${sum.failedCount} failed` : ''}
            </span>
            {tokenText && (
              <span className="run-bar-meta" {...tip(tokenTip)}>
                {tokenText}
              </span>
            )}
          </div>
        </div>
        <span className="run-bar-space" />
        <div className="run-seg" role="radiogroup" aria-label="Direction">
          <button
            type="button"
            role="radio"
            aria-checked={orientation === 'down'}
            aria-label="Top to bottom"
            className="run-seg-btn"
            data-on={orientation === 'down' ? 'true' : undefined}
            onClick={() => setDirection('down')}
            {...tip('Top to bottom')}
          >
            <Icon icon={ArrowDown} />
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={orientation === 'right'}
            aria-label="Left to right"
            className="run-seg-btn"
            data-on={orientation === 'right' ? 'true' : undefined}
            onClick={() => setDirection('right')}
            {...tip('Left to right')}
          >
            <Icon icon={ArrowRight} />
          </button>
        </div>
        <button
          type="button"
          className="secondary compact"
          aria-pressed={replayOn}
          onClick={() => (replayOn ? setReplayOn(false) : startReplay())}
          {...tip('Step through what happened, in order', { kbd: 'Space' })}
        >
          <Icon icon={replayOn ? History : Play} />
          Replay
        </button>
        <button
          type="button"
          className="secondary compact hx-open"
          onClick={() =>
            openHistoryExport({ scope: 'turn', agentId: turn.agentId, turnId: turn.turnId })
          }
          data-testid="run-export"
          {...tip('Export this turn as a flowchart or a report')}
        >
          <Icon icon={Download} />
          Export…
        </button>
      </div>

      <div className="run-main">
        <div className="run-stage">
          <RunCanvas
            key={`${turn.agentId}:${turn.turnId}:${orientation}`}
            layout={layout}
            selectedId={pickedId}
            onSelect={select}
            onActivate={activate}
            shown={shown}
            currentId={frameId}
            reveal={reveal}
            centerOnSelect={replayOn}
            onUserMove={() => setFollow(false)}
            handle={canvas}
          />
          {running && !follow && (
            <button
              type="button"
              className="run-latest secondary compact"
              onClick={() => {
                setFollow(true);
              }}
            >
              Follow the latest step
            </button>
          )}
          {replayOn && (
            <RunReplayBar
              frames={frames}
              state={replay}
              totalMs={Math.max(0, (turn.endedAt ?? now) - turn.startedAt)}
              titleOf={(id) => flow.nodes.get(id)?.title ?? ''}
              dispatch={dispatch}
              onClose={() => {
                setReplayOn(false);
                dispatch({ type: 'pause' });
              }}
            />
          )}
        </div>
        <RunInspector
          key={selected?.id ?? 'summary'}
          model={model}
          reviewId={review?.id ?? null}
          hint={selected === null}
          onAction={act}
          onPickStep={pickStep}
          onClose={() => setSelectedId(null)}
        />
      </div>
    </div>
  );
}
