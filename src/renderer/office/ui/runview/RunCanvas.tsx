import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type Ref,
} from 'react';
import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import type { PlacedNode, RunLayout } from '@shared/runLayout';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { NODE_ICON, STATUS_ICON, STATUS_WORDS } from './runIcons';
import {
  centerView,
  clampView,
  fitView,
  neighbor,
  panBy,
  revealView,
  visibleParts,
  worldRect,
  zoomAt,
  type Direction,
  type Size,
  type View,
} from './runCanvasMath';

export interface RunCanvasHandle {
  fit(mode?: 'start' | 'all'): void;
  zoom(factor: number): void;
}

interface Props {
  layout: RunLayout;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onActivate: (id: string) => void;
  shown: ReadonlySet<string> | null;
  currentId: string | null;
  reveal: { id: string; nonce: number } | null;
  // Keep the picked node in the middle (a replay: the steps still to come stay in sight ahead of
  // it)
  centerOnSelect?: boolean;
  onUserMove?: () => void;
  handle?: Ref<RunCanvasHandle>;
}

/** Draw nodes this far (screen pixels) outside the window too, so a pan never shows a hole */
const CULL_MARGIN = 700;
const CULL_STEP = 240;

const ARROWS: Record<string, Direction> = {
  ArrowDown: 'down',
  ArrowUp: 'up',
  ArrowLeft: 'left',
  ArrowRight: 'right',
};

interface NodeProps {
  placed: PlacedNode;
  selected: boolean;
  current: boolean;
  future: boolean;
}

const FlowNodeCard = memo(function FlowNodeCard({ placed, selected, current, future }: NodeProps) {
  const { node } = placed;
  const StatusGlyph = STATUS_ICON[node.status];
  const words = STATUS_WORDS[node.status];
  return (
    <div
      id={`rn-${node.id}`}
      role="option"
      aria-selected={selected}
      aria-label={[node.title, node.detail, words].filter(Boolean).join('. ')}
      className="rn"
      data-node-id={node.id}
      data-kind={node.kind}
      data-status={node.status}
      data-depth={node.depth}
      data-selected={selected ? 'true' : undefined}
      data-current={current ? 'true' : undefined}
      data-future={future ? 'true' : undefined}
      style={{ left: placed.x, top: placed.y, width: placed.w, height: placed.h }}
      {...tip(node.detail === '' ? node.title : node.title + '. ' + node.detail, {
        side: 'bottom',
      })}
    >
      <span className="rn-icon">
        <Icon icon={NODE_ICON[node.icon]} />
      </span>
      <span className="rn-text">
        <span className="rn-title">{node.title}</span>
        {node.detail !== '' && <span className="rn-detail">{node.detail}</span>}
      </span>
      {StatusGlyph && (
        <span className="rn-status" data-status={node.status} aria-hidden="true">
          <Icon icon={StatusGlyph} />
        </span>
      )}
    </div>
  );
});

export function RunCanvas(props: Props) {
  const {
    layout,
    selectedId,
    onSelect,
    onActivate,
    shown,
    currentId,
    reveal,
    centerOnSelect = false,
    onUserMove,
  } = props;
  const surface = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>({ w: 800, h: 500 });
  // null = the fitted view, worked out from the layout and the window
  const [manual, setManual] = useState<View | null>(null);
  const [animate, setAnimate] = useState(false);
  const [grabbing, setGrabbing] = useState(false);
  const animateTimer = useRef<number | null>(null);
  const pan = useRef<{
    id: number;
    sx: number;
    sy: number;
    ox: number;
    oy: number;
    moved: boolean;
  } | null>(null);
  const fitted = useMemo(() => fitView(layout, size, 'start'), [layout, size]);
  const view = manual ?? fitted;
  const viewRef = useRef(view);
  const sizeRef = useRef(size);
  const layoutRef = useRef(layout);
  useLayoutEffect(() => {
    viewRef.current = view;
    sizeRef.current = size;
    layoutRef.current = layout;
  });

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

  const glide = useCallback((next: View | null) => {
    setAnimate(true);
    if (animateTimer.current !== null) window.clearTimeout(animateTimer.current);
    animateTimer.current = window.setTimeout(() => setAnimate(false), 320);
    setManual(next);
  }, []);
  useEffect(
    () => () => {
      if (animateTimer.current !== null) window.clearTimeout(animateTimer.current);
    },
    [],
  );

  const userMoved = useCallback(() => onUserMove?.(), [onUserMove]);

  const fitTo = useCallback(
    (mode: 'start' | 'all' = 'start') => {
      glide(mode === 'all' ? fitView(layoutRef.current, sizeRef.current, 'all') : null);
    },
    [glide],
  );
  const zoomBy = useCallback(
    (factor: number) => {
      userMoved();
      const s = sizeRef.current;
      glide(zoomAt(viewRef.current, factor, s.w / 2, s.h / 2));
    },
    [glide, userMoved],
  );
  useImperativeHandle(props.handle, () => ({ fit: fitTo, zoom: zoomBy }), [fitTo, zoomBy]);

  // Wheel: scroll the picture; with Ctrl (or a trackpad pinch) zoom around the pointer
  useEffect(() => {
    const el = surface.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      userMoved();
      setAnimate(false);
      const box = el.getBoundingClientRect();
      const current = viewRef.current;
      const l = layoutRef.current;
      if (event.ctrlKey || event.metaKey) {
        const next = zoomAt(
          current,
          Math.exp(-event.deltaY * 0.0022),
          event.clientX - box.left,
          event.clientY - box.top,
        );
        setManual(clampView(next, { w: l.width, h: l.height }, sizeRef.current));
        return;
      }
      const dx = event.shiftKey ? -event.deltaY : -event.deltaX;
      const dy = event.shiftKey ? 0 : -event.deltaY;
      setManual(clampView(panBy(current, dx, dy), { w: l.width, h: l.height }, sizeRef.current));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [userMoved]);

  // Bring a node into view when asked.
  useEffect(() => {
    if (!reveal) return;
    const placed = layoutRef.current.byId.get(reveal.id);
    if (!placed) return;
    const next = revealView(viewRef.current, sizeRef.current, placed);
    if (next !== viewRef.current) glide(next);
  }, [reveal, glide]);

  // Only what is on screen (plus a margin) is drawn. The window of "on screen" moves in steps.
  const cullX = Math.round(view.x / CULL_STEP) * CULL_STEP;
  const cullY = Math.round(view.y / CULL_STEP) * CULL_STEP;
  const visible = useMemo(
    () =>
      visibleParts(layout, worldRect({ scale: view.scale, x: cullX, y: cullY }, size, CULL_MARGIN)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the quantised position is the dependency, not every pixel
    [layout, view.scale, cullX, cullY, size],
  );
  const drawn = useMemo(() => {
    const extra = selectedId ? layout.byId.get(selectedId) : undefined;
    return extra && !visible.nodes.includes(extra) ? [...visible.nodes, extra] : visible.nodes;
  }, [visible, selectedId, layout]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest('[data-node-id], .rc-controls')) return;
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
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const p = pan.current;
    if (!p || p.id !== event.pointerId) return;
    const dx = event.clientX - p.sx;
    const dy = event.clientY - p.sy;
    if (!p.moved && Math.hypot(dx, dy) < 4) return;
    if (!p.moved) {
      userMoved();
      setGrabbing(true);
    }
    p.moved = true;
    setAnimate(false);
    setManual({ scale: view.scale, x: p.ox + dx, y: p.oy + dy });
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const p = pan.current;
    if (!p || p.id !== event.pointerId) return;
    pan.current = null;
    setGrabbing(false);
    if (!p.moved) onSelect(null);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const key = event.key;
    const current = selectedId ? layout.byId.get(selectedId) : undefined;
    const direction = ARROWS[key];
    if (direction) {
      event.preventDefault();
      if (!current) {
        const first = layout.nodes[0];
        if (first) onSelect(first.node.id);
        return;
      }
      const next = neighbor(layout.nodes, current, direction);
      if (next) onSelect(next.node.id);
      return;
    }
    switch (key) {
      case 'Home':
      case 'End': {
        event.preventDefault();
        const target = key === 'Home' ? layout.nodes[0] : layout.nodes[layout.nodes.length - 1];
        if (target) onSelect(target.node.id);
        return;
      }
      case 'Enter':
        if (current) {
          event.preventDefault();
          onActivate(current.node.id);
        }
        return;
      case 'Escape':
        if (selectedId) {
          event.preventDefault();
          event.stopPropagation();
          onSelect(null);
        }
        return;
      case '+':
      case '=':
        event.preventDefault();
        zoomBy(1.25);
        return;
      case '-':
        event.preventDefault();
        zoomBy(0.8);
        return;
      case '0':
        event.preventDefault();
        fitTo('all');
        return;
      case 'PageDown':
      case 'PageUp': {
        event.preventDefault();
        userMoved();
        const l = layoutRef.current;
        const step =
          (key === 'PageDown' ? -1 : 1) * size.h * 0.8 * (l.orientation === 'down' ? 1 : 0);
        const stepX =
          (key === 'PageDown' ? -1 : 1) * size.w * 0.8 * (l.orientation === 'right' ? 1 : 0);
        glide(clampView(panBy(view, stepX, step), { w: l.width, h: l.height }, size));
        return;
      }
      default:
    }
  };

  // the node you pick with the keyboard comes into view
  const lastSelected = useRef<string | null>(null);
  useEffect(() => {
    if (selectedId === null || selectedId === lastSelected.current) {
      lastSelected.current = selectedId;
      return;
    }
    lastSelected.current = selectedId;
    const placed = layoutRef.current.byId.get(selectedId);
    if (!placed) return;
    const next = centerOnSelect
      ? centerView(viewRef.current, sizeRef.current, placed)
      : revealView(viewRef.current, sizeRef.current, placed);
    if (next !== viewRef.current) glide(next);
  }, [selectedId, centerOnSelect, glide]);

  const futureOf = (id: string): boolean => shown !== null && !shown.has(id);

  return (
    <div
      ref={surface}
      className="rc"
      role="listbox"
      tabIndex={0}
      aria-label="Steps of this run. Arrow keys move between steps."
      aria-orientation={layout.orientation === 'down' ? 'vertical' : 'horizontal'}
      aria-activedescendant={selectedId ? `rn-${selectedId}` : undefined}
      data-grabbing={grabbing ? 'true' : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
      onFocus={(e) => {
        // Tabbing into the picture lands on a step, so the arrows have somewhere to start.
        if (e.target === e.currentTarget && selectedId === null && layout.nodes[0]) {
          onSelect(layout.nodes[0].node.id);
        }
      }}
      onDoubleClick={(e) => {
        const id = (e.target as HTMLElement).closest<HTMLElement>('[data-node-id]')?.dataset.nodeId;
        if (id) onActivate(id);
      }}
      onClick={(e) => {
        const id = (e.target as HTMLElement).closest<HTMLElement>('[data-node-id]')?.dataset.nodeId;
        if (id) onSelect(id);
      }}
    >
      <div
        className="rc-world"
        data-animate={animate ? 'true' : undefined}
        style={{
          width: layout.width,
          height: layout.height,
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
        }}
      >
        <svg
          className="rc-svg"
          width={layout.width}
          height={layout.height}
          aria-hidden="true"
          focusable="false"
        >
          {visible.bands.map((b) => (
            <rect
              key={b.id}
              className="rc-band"
              data-depth={b.depth}
              x={b.x}
              y={b.y}
              width={b.w}
              height={b.h}
              data-future={shown !== null && !shown.has(b.helperNodeId) ? 'true' : undefined}
            />
          ))}
          {visible.edges.map((e) => (
            <path
              key={e.id}
              className="rc-edge"
              d={e.d}
              data-future={
                shown !== null && !(shown.has(e.to) && shown.has(e.from)) ? 'true' : undefined
              }
            />
          ))}
        </svg>
        {drawn.map((placed) => (
          <FlowNodeCard
            key={placed.node.id}
            placed={placed}
            selected={placed.node.id === selectedId}
            current={placed.node.id === currentId}
            future={futureOf(placed.node.id)}
          />
        ))}
      </div>

      <div className="rc-controls" role="group" aria-label="Zoom">
        <button
          type="button"
          className="ghost icon-button compact"
          aria-label="Zoom in"
          onClick={() => zoomBy(1.25)}
          {...tip('Zoom in', { kbd: '+' })}
        >
          <Icon icon={ZoomIn} />
        </button>
        <button
          type="button"
          className="ghost icon-button compact"
          aria-label="Zoom out"
          onClick={() => zoomBy(0.8)}
          {...tip('Zoom out', { kbd: '-' })}
        >
          <Icon icon={ZoomOut} />
        </button>
        <button
          type="button"
          className="ghost icon-button compact"
          aria-label="Fit the whole run"
          onClick={() => fitTo('all')}
          {...tip('Fit the whole run', { kbd: '0' })}
        >
          <Icon icon={Maximize2} />
        </button>
      </div>
    </div>
  );
}
