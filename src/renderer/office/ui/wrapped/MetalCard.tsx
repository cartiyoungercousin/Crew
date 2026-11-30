import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCw } from 'lucide-react';
import { Icon } from '../../../shared/theme/Icon';
import { prefersReducedMotion } from '../../../shared/theme/theme';
import { CARD_RADIUS, REST_LIGHT, type CardLight } from './cardMetal';
import type { Edge } from './cardLooks';
import { edgeLight, lightAt, restAngle, settle, tiltFor, type CardPose } from './cardSpin';

const SHEETS = [-4, -3, -2, -1, 0, 1, 2, 3, 4] as const;
// pointer travel (px) that turns the card half way round.
const HALF_TURN_PX = 420;

export type CardSide = 'front' | 'back';

interface Props {
  width: number;
  height: number;
  designWidth: number;
  edge: Edge;
  /** What the front says, for screen readers */
  label: string;
  backLabel: string;
  // Draw a side with the lamp where it now is.
  paint: (canvas: HTMLCanvasElement, side: CardSide, light: CardLight) => void;
}

export function MetalCard({ width, height, designWidth, edge, label, backLabel, paint }: Props) {
  const solid = useRef<HTMLDivElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const back = useRef<HTMLCanvasElement>(null);
  const pose = useRef<CardPose>({ rx: 0, ry: 0, vx: 0, vy: 0 });
  const target = useRef({ rx: 0, ry: 0 });
  const drag = useRef<{ id: number; x: number; y: number; at: number } | null>(null);
  const raf = useRef(0);
  const [turned, setTurned] = useState(false);

  const paintRef = useRef(paint);

  const show = useCallback(() => {
    const el = solid.current;
    const { rx, ry } = pose.current;
    if (!el) return;
    const still = Math.abs(rx) < 0.01 && Math.abs(ry % 180) < 0.01;
    el.style.transform = `rotateX(${rx.toFixed(3)}deg) rotateY(${ry.toFixed(3)}deg)`;
    el.style.setProperty('--edge-light', edgeLight(ry).toFixed(3));
    const side: CardSide = Math.cos((ry * Math.PI) / 180) >= 0 ? 'front' : 'back';
    const canvas = side === 'front' ? front.current : back.current;
    if (canvas) paintRef.current(canvas, side, still ? REST_LIGHT : lightAt(rx, ry));
  }, []);

  const run = useCallback(() => {
    if (raf.current) return;
    let last = performance.now();
    const step = (now: number): void => {
      raf.current = 0;
      const dt = Math.min(0.034, Math.max(0.001, (now - last) / 1000));
      last = now;
      const moving = drag.current !== null || settle(pose.current, target.current, dt);
      show();
      if (moving && drag.current === null) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  }, [show]);

  const goTo = useCallback(
    (rx: number, ry: number) => {
      target.current = { rx, ry };
      setTurned(Math.abs(Math.round(ry / 180)) % 2 === 1);
      if (prefersReducedMotion()) {
        pose.current = { rx, ry, vx: 0, vy: 0 };
        show();
      } else run();
    },
    [run, show],
  );

  // a new drawing (another period, the portrait arriving): both sides again, where the card now is
  useEffect(() => {
    paintRef.current = paint;
    if (front.current) paint(front.current, 'front', REST_LIGHT);
    if (pose.current.rx !== 0 || pose.current.ry % 180 !== 0) show();
    // the back is not seen yet: it waits until the front is on screen (turned to before that,
    // `show` draws it)
    const later = window.setTimeout(() => {
      if (back.current) paint(back.current, 'back', REST_LIGHT);
      show();
    }, 260);
    return () => window.clearTimeout(later);
  }, [paint, show]);

  // it arrives with a small swing, so the light runs over it once
  useEffect(() => {
    if (!prefersReducedMotion()) {
      pose.current = { rx: 4, ry: -26, vx: 0, vy: 0 };
      run();
    }
    return () => {
      cancelAnimationFrame(raf.current);
      raf.current = 0;
    };
  }, [run]);

  const flip = useCallback(() => goTo(0, restAngle(target.current.ry, 0) + 180), [goTo]);

  return (
    <div
      className="wrapped-scene"
      style={{
        ['--card-ratio' as string]: width / height,
        ['--card-round' as string]: CARD_RADIUS / designWidth,
        ['--edge-hi' as string]: edge.bright,
        ['--edge-lo' as string]: edge.dark,
      }}
    >
      <div className="wrapped-air">
        <div
          className="wrapped-hold"
          data-testid="wrapped-hold"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now() };
            pose.current.vx = 0;
            pose.current.vy = 0;
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (d && d.id === e.pointerId) {
              const now = performance.now();
              const dt = Math.max(0.004, (now - d.at) / 1000);
              const dy = ((e.clientX - d.x) / HALF_TURN_PX) * 180;
              const dx = (-(e.clientY - d.y) / HALF_TURN_PX) * 180;
              const p = pose.current;
              p.ry += dy;
              p.rx = Math.max(-42, Math.min(42, p.rx + dx));
              p.vy = p.vy * 0.6 + (dy / dt) * 0.4;
              p.vx = p.vx * 0.6 + (dx / dt) * 0.4;
              drag.current = { id: d.id, x: e.clientX, y: e.clientY, at: now };
              run();
              return;
            }
            if (e.pointerType !== 'mouse' || prefersReducedMotion()) return;
            const box = e.currentTarget.getBoundingClientRect();
            const lean = tiltFor(
              (e.clientX - box.left) / box.width,
              (e.clientY - box.top) / box.height,
            );
            target.current = { rx: lean.rx, ry: restAngle(target.current.ry, 0) + lean.ry };
            run();
          }}
          onPointerUp={(e) => {
            const d = drag.current;
            if (!d || d.id !== e.pointerId) return;
            drag.current = null;
            // held still before letting go: no throw
            if (performance.now() - d.at > 80) pose.current.vy = pose.current.vx = 0;
            goTo(0, restAngle(pose.current.ry, pose.current.vy));
          }}
          onPointerCancel={() => {
            drag.current = null;
            goTo(0, restAngle(pose.current.ry, 0));
          }}
          onPointerLeave={() => {
            if (!drag.current) goTo(0, restAngle(target.current.ry, 0));
          }}
          onDoubleClick={flip}
        >
          <div className="wrapped-solid" ref={solid}>
            {SHEETS.map((z) => (
              <span
                key={z}
                className="wrapped-sheet"
                style={{ transform: `translateZ(${z}px)` }}
                aria-hidden="true"
              />
            ))}
            <canvas
              className="wrapped-card"
              ref={front}
              width={width}
              height={height}
              role="img"
              aria-label={label}
              aria-hidden={turned}
              data-testid="wrapped-canvas"
            />
            <canvas
              className="wrapped-card wrapped-card-back"
              ref={back}
              width={width}
              height={height}
              role="img"
              aria-label={backLabel}
              aria-hidden={!turned}
              data-testid="wrapped-canvas-back"
            />
          </div>
        </div>
      </div>
      <button
        type="button"
        className="ghost compact wrapped-flip"
        onClick={flip}
        aria-pressed={turned}
        data-testid="wrapped-flip"
      >
        <Icon icon={RotateCw} />
        Turn over
      </button>
    </div>
  );
}
