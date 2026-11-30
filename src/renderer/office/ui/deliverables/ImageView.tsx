import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Maximize, Minus, Plus, ScanSearch } from 'lucide-react';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';

interface View {
  scale: number;
  x: number;
  y: number;
}

const MAX_SCALE = 16;
const FALLBACK = { w: 800, h: 600 };

export function ImageView({ url, alt }: { url: string; alt: string }) {
  const stage = useRef<HTMLDivElement>(null);
  // the picture's own size: a ref for the handlers, and the same value as state for drawing
  const natural = useRef(FALLBACK);
  const [size0, setSize0] = useState(FALLBACK);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const fitted = useRef(true);
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const [ready, setReady] = useState(false);
  const [broken, setBroken] = useState(false);
  const [fitScale, setFitScale] = useState(1);

  const size = (): { w: number; h: number } => {
    const box = stage.current?.getBoundingClientRect();
    return { w: box?.width ?? 600, h: box?.height ?? 400 };
  };

  const fit = useCallback(() => {
    const { w, h } = size();
    const n = natural.current;
    const scale = Math.min(w / n.w, h / n.h, 1);
    fitted.current = true;
    setFitScale(scale);
    setView({ scale, x: (w - n.w * scale) / 2, y: (h - n.h * scale) / 2 });
  }, []);

  const zoomTo = useCallback((scale: number, cx?: number, cy?: number) => {
    const { w, h } = size();
    const px = cx ?? w / 2;
    const py = cy ?? h / 2;
    fitted.current = false;
    setView((v) => {
      const next = Math.min(MAX_SCALE, Math.max(0.05, scale));
      const k = next / v.scale;
      return { scale: next, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
    });
  }, []);

  const actual = useCallback(() => zoomTo(1), [zoomTo]);

  // the wheel needs a listener that may cancel the scroll, which React's own wheel prop cannot do
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const box = el.getBoundingClientRect();
      setView((v) => {
        const next = Math.min(MAX_SCALE, Math.max(0.05, v.scale * Math.exp(-e.deltaY * 0.0016)));
        const k = next / v.scale;
        const px = e.clientX - box.left;
        const py = e.clientY - box.top;
        fitted.current = false;
        return { scale: next, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // a pane that changes size re-fits a picture the user has not zoomed
  useEffect(() => {
    const el = stage.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const watcher = new ResizeObserver(() => {
      if (fitted.current && ready) fit();
    });
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [fit, ready]);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, ox: view.x, oy: view.y };
    e.currentTarget.dataset.dragging = 'true';
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    fitted.current = false;
    setView((v) => ({ ...v, x: d.ox + e.clientX - d.x, y: d.oy + e.clientY - d.y }));
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    drag.current = null;
    delete e.currentTarget.dataset.dragging;
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    if (Math.abs(view.scale - 1) < 0.01) fit();
    else zoomTo(1, e.clientX - box.left, e.clientY - box.top);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = 48;
    if (e.key === '+' || e.key === '=') zoomTo(view.scale * 1.25);
    else if (e.key === '-' || e.key === '_') zoomTo(view.scale / 1.25);
    else if (e.key === '0') fit();
    else if (e.key === '1') actual();
    else if (e.key === 'ArrowLeft') setView((v) => ({ ...v, x: v.x + step }));
    else if (e.key === 'ArrowRight') setView((v) => ({ ...v, x: v.x - step }));
    else if (e.key === 'ArrowUp') setView((v) => ({ ...v, y: v.y + step }));
    else if (e.key === 'ArrowDown') setView((v) => ({ ...v, y: v.y - step }));
    else return;
    e.preventDefault();
  };

  const percent = Math.round(view.scale * 100);
  return (
    <div className="dv-image">
      <div
        ref={stage}
        className="dv-image-stage"
        role="img"
        aria-label={`${alt}. Scroll to zoom, drag to move, double click to switch between fit and full size.`}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={onDoubleClick}
        onKeyDown={onKeyDown}
      >
        {!broken && (
          <img
            className="dv-image-img"
            src={url}
            alt=""
            draggable={false}
            data-ready={ready ? 'true' : undefined}
            style={{
              width: size0.w,
              height: size0.h,
              transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
            }}
            onLoad={(e) => {
              const img = e.currentTarget;
              natural.current = {
                w: img.naturalWidth > 0 ? img.naturalWidth : FALLBACK.w,
                h: img.naturalHeight > 0 ? img.naturalHeight : FALLBACK.h,
              };
              setSize0(natural.current);
              setReady(true);
              fit();
            }}
            onError={() => setBroken(true)}
          />
        )}
        {broken && (
          <p className="dv-image-broken">
            This picture cannot be shown. Open it with your default app.
          </p>
        )}
      </div>
      <div className="dv-image-bar" role="toolbar" aria-label="Zoom">
        <button
          type="button"
          className="ghost icon-button compact"
          aria-label="Zoom out"
          onClick={() => zoomTo(view.scale / 1.25)}
          {...tip('Zoom out', { kbd: '-' })}
        >
          <Icon icon={Minus} />
        </button>
        <span className="dv-image-zoom" aria-live="polite">
          {percent}%
        </span>
        <button
          type="button"
          className="ghost icon-button compact"
          aria-label="Zoom in"
          onClick={() => zoomTo(view.scale * 1.25)}
          {...tip('Zoom in', { kbd: '+' })}
        >
          <Icon icon={Plus} />
        </button>
        <span className="dv-bar-sep" aria-hidden="true" />
        <button
          type="button"
          className="ghost icon-button compact"
          aria-label="Fit to the pane"
          data-on={Math.abs(view.scale - fitScale) < 0.005 ? 'true' : undefined}
          onClick={fit}
          {...tip('Fit to the pane', { kbd: '0' })}
        >
          <Icon icon={Maximize} />
        </button>
        <button
          type="button"
          className="ghost icon-button compact"
          aria-label="Actual size"
          data-on={Math.abs(view.scale - 1) < 0.005 ? 'true' : undefined}
          onClick={actual}
          {...tip('Actual size', { kbd: '1' })}
        >
          <Icon icon={ScanSearch} />
        </button>
      </div>
    </div>
  );
}
