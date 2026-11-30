import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEventHandler,
  type PointerEvent as ReactPointerEvent,
  type Ref,
} from 'react';
import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import type { AgentState } from '@shared/agent';
import type { Step, WorkflowIssue } from '@shared/workflow';
import type { AlarmView } from '@shared/workflowAlarm';
import { fitTransform, type BoardLayout, type Pt } from '@shared/workflowBoardLayout';
import { findStep } from '@shared/workflowEditorModel';
import type { TrailState } from '@shared/workflowRunTrail';
import type { Trigger } from '@shared/workflowTriggers';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { BoardCard, type CardContext } from './WorkflowBoardCards';

export interface CanvasHandle {
  toBoard(clientX: number, clientY: number): Pt;
  fit(): void;
  edgePan(clientX: number, clientY: number): boolean;
}

export type DragKind = 'new' | 'move' | 'sticker' | null;

interface Props {
  steps: readonly Step[];
  trigger: Trigger;
  layout: BoardLayout;
  agents: readonly AgentState[];
  selectedId: string | null;
  issuesByStep: ReadonlyMap<string, WorkflowIssue[]>;
  alarm: AlarmView;
  ringing: boolean;
  readOnly: boolean;
  trail: TrailState | null;
  taken: ReadonlySet<string> | null;
  runAgentOf: (stepId: string) => string | null;
  dragKind: DragKind;
  hoverSlotId: string | null;
  hoverNodeId: string | null;
  liftedId: string | null;
  onSelect: (id: string | null) => void;
  onCardPointerDown: (nodeId: string, event: ReactPointerEvent<HTMLElement>) => void;
  onKeyDown: KeyboardEventHandler<HTMLElement>;
  handle?: Ref<CanvasHandle>;
}

const MIN_SCALE = 0.25;
const MAX_SCALE = 1.6;

export function WorkflowBoardCanvas(props: Props) {
  const {
    steps,
    trigger,
    layout,
    agents,
    selectedId,
    issuesByStep,
    alarm,
    ringing,
    readOnly,
    trail,
    taken,
    runAgentOf,
    dragKind,
    hoverSlotId,
    hoverNodeId,
    liftedId,
    onSelect,
    onCardPointerDown,
    onKeyDown,
  } = props;
  const surface = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 900, h: 560 });
  const [manual, setManual] = useState<{ scale: number; x: number; y: number } | null>(null);
  const pan = useRef<{
    id: number;
    sx: number;
    sy: number;
    ox: number;
    oy: number;
    moved: boolean;
  } | null>(null);

  const manualRef = useRef(manual);
  useEffect(() => {
    manualRef.current = manual;
  }, [manual]);
  const fitted = useMemo(() => fitTransform(layout, size, 1), [layout, size]);
  const view = manual ?? fitted;

  useEffect(() => {
    const el = surface.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (box && box.width > 0 && box.height > 0) setSize({ w: box.width, h: box.height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Wheel zoom around the pointer. A native listener, so the page does not scroll with it.
  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);
  useEffect(() => {
    const el = surface.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const box = el.getBoundingClientRect();
      const px = event.clientX - box.left;
      const py = event.clientY - box.top;
      const current = viewRef.current;
      const next = Math.max(
        MIN_SCALE,
        Math.min(MAX_SCALE, current.scale * Math.exp(-event.deltaY * 0.0012)),
      );
      const k = next / current.scale;
      setManual({ scale: next, x: px - (px - current.x) * k, y: py - (py - current.y) * k });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const zoomBy = useCallback(
    (factor: number) => {
      const current = viewRef.current;
      const next = Math.max(MIN_SCALE, Math.min(MAX_SCALE, current.scale * factor));
      const k = next / current.scale;
      const cx = size.w / 2;
      const cy = size.h / 2;
      setManual({ scale: next, x: cx - (cx - current.x) * k, y: cy - (cy - current.y) * k });
    },
    [size],
  );

  useImperativeHandle(
    props.handle,
    () => ({
      toBoard(clientX, clientY) {
        const box = surface.current?.getBoundingClientRect();
        const v = viewRef.current;
        return {
          x: (clientX - (box?.left ?? 0) - v.x) / v.scale,
          y: (clientY - (box?.top ?? 0) - v.y) / v.scale,
        };
      },
      fit() {
        setManual(null);
      },
      edgePan(clientX, clientY) {
        const box = surface.current?.getBoundingClientRect();
        if (!box || !manualRef.current) return false;
        const zone = 40;
        const speed = (d: number) => Math.round(Math.min(1, (zone - d) / zone) * 14);
        let dx = 0;
        let dy = 0;
        if (clientX < box.left + zone) dx = speed(clientX - box.left);
        else if (clientX > box.right - zone) dx = -speed(box.right - clientX);
        if (clientY < box.top + zone) dy = speed(clientY - box.top);
        else if (clientY > box.bottom - zone) dy = -speed(box.bottom - clientY);
        if (dx === 0 && dy === 0) return false;
        const m = manualRef.current;
        setManual({ scale: m.scale, x: m.x + dx, y: m.y + dy });
        return true;
      },
    }),
    [],
  );

  const onSurfaceDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('[data-node], .wfb-zoom'))
      return;
    pan.current = {
      id: event.pointerId,
      sx: event.clientX,
      sy: event.clientY,
      ox: view.x,
      oy: view.y,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onSurfaceMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const p = pan.current;
    if (!p || p.id !== event.pointerId) return;
    const dx = event.clientX - p.sx;
    const dy = event.clientY - p.sy;
    if (!p.moved && Math.hypot(dx, dy) < 4) return;
    p.moved = true;
    setManual({ scale: view.scale, x: p.ox + dx, y: p.oy + dy });
  };
  const onSurfaceUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const p = pan.current;
    if (!p || p.id !== event.pointerId) return;
    pan.current = null;
    if (!p.moved) onSelect(null);
  };

  const ctx: CardContext = {
    agentName: (id) => agents.find((a) => a.config.id === id)?.config.name ?? null,
    trigger,
    alarm,
    ringing,
    runAgentOf,
    colorOf: (id) => agents.find((a) => a.config.id === id)?.config.color ?? null,
  };
  const inRun = trail !== null;

  return (
    <div
      ref={surface}
      className="wfb-surface"
      data-drag={dragKind ?? undefined}
      tabIndex={0}
      aria-label="Workflow board"
      onKeyDown={onKeyDown}
      onPointerDown={onSurfaceDown}
      onPointerMove={onSurfaceMove}
      onPointerUp={onSurfaceUp}
      onPointerCancel={() => {
        pan.current = null;
      }}
    >
      <div
        className="wfb-world"
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
      >
        {layout.nodes
          .slice()
          .sort((a, b) => Number(b.kind === 'loop') - Number(a.kind === 'loop'))
          .map((node) => {
            const step = node.stepId ? findStep(steps, node.stepId) : null;
            const mark =
              node.kind === 'trigger'
                ? trail && trail.visited.length > 0
                  ? ('done' as const)
                  : undefined
                : node.stepId && trail
                  ? trail.marks.get(node.stepId)
                  : undefined;
            const onTrail =
              !trail ||
              node.kind === 'trigger' ||
              node.kind === 'slot' ||
              (node.stepId !== null && (trail.visited.includes(node.stepId) || mark === 'running'));
            return (
              <BoardCard
                key={node.id}
                node={node}
                step={step}
                ctx={ctx}
                selected={selectedId === (node.kind === 'trigger' ? 'trigger' : node.stepId)}
                issues={node.stepId ? (issuesByStep.get(node.stepId) ?? []) : []}
                mark={mark}
                trail={trail}
                dim={inRun && !onTrail}
                dropOver={hoverNodeId === node.id}
                lifted={liftedId === node.id}
                readOnly={readOnly}
                onPointerDown={
                  node.kind === 'join' ? undefined : (e) => onCardPointerDown(node.id, e)
                }
                onClick={() => onSelect(node.kind === 'trigger' ? 'trigger' : node.stepId)}
              />
            );
          })}

        {layout.edges
          .filter((e) => e.label || e.kind === 'loop')
          .map((e) => {
            const loop = e.kind === 'loop';
            const owner = e.owner ? findStep(steps, e.owner) : null;
            const text = loop && owner?.kind === 'loop' ? `max ${owner.max}` : e.label;
            return (
              <span
                key={`tag:${e.id}`}
                className="wfb-edge-tag"
                data-kind={e.kind}
                data-dim={taken && !taken.has(e.id) ? true : undefined}
                style={{ left: e.mid.x, top: e.mid.y }}
              >
                {text}
              </span>
            );
          })}

        {dragKind !== null &&
          layout.slots.map((slot) => (
            <span
              key={slot.id}
              className="wfb-dropslot"
              data-hover={hoverSlotId === slot.id || undefined}
              style={{ left: slot.x, top: slot.y }}
              aria-hidden="true"
            />
          ))}

        <svg
          className="wfb-strings"
          width={layout.bounds.w}
          height={layout.bounds.h}
          style={{ left: layout.bounds.x, top: layout.bounds.y }}
          viewBox={`${layout.bounds.x} ${layout.bounds.y} ${layout.bounds.w} ${layout.bounds.h}`}
          aria-hidden="true"
        >
          {layout.edges.map((e) => {
            const on = taken?.has(e.id) ?? false;
            return (
              <g
                key={e.id}
                className="wfb-edge"
                data-kind={e.kind}
                data-taken={on || undefined}
                data-dim={taken && !on ? true : undefined}
              >
                {on && <path d={e.d} className="wfb-string-trail" />}
                <path d={e.d} className="wfb-string" />
                <circle cx={e.from.x} cy={e.from.y} r={4.5} className="wfb-string-pin" />
                <circle cx={e.to.x} cy={e.to.y} r={4.5} className="wfb-string-pin" />
              </g>
            );
          })}
        </svg>
      </div>

      <div className="wfb-zoom" role="group" aria-label="Zoom">
        <button
          type="button"
          className="secondary compact icon-button"
          aria-label="Zoom out"
          onClick={() => zoomBy(0.8)}
          {...tip('Zoom out')}
        >
          <Icon icon={ZoomOut} />
        </button>
        <button
          type="button"
          className="secondary compact icon-button"
          aria-label="Zoom in"
          onClick={() => zoomBy(1.25)}
          {...tip('Zoom in')}
        >
          <Icon icon={ZoomIn} />
        </button>
        <button
          type="button"
          className="secondary compact icon-button"
          aria-label="Fit to the board"
          onClick={() => setManual(null)}
          {...tip('Fit everything')}
        >
          <Icon icon={Maximize2} />
        </button>
      </div>
    </div>
  );
}
