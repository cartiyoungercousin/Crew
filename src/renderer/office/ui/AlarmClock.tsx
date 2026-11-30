import { useEffect, useRef } from 'react';
import type { AlarmView } from '@shared/workflowAlarm';
import { prefersReducedMotion } from '../../shared/theme/theme';
import { tip } from '../../shared/theme/TooltipHost';
import { drawAlarmClock } from '../scene/alarmClockDraw';

interface Props {
  alarm: AlarmView;
  size?: number;
  // A trigger just fired: shake and ring for a moment.
  ringing?: boolean;
  className?: string;
}

export function AlarmClock({ alarm, size = 36, ringing = false, className }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const state = alarm.state;
  const left = alarm.budgetLeft;

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    el.width = Math.round(size * ratio);
    el.height = Math.round(size * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const still = prefersReducedMotion();
    const paint = () => {
      drawAlarmClock(ctx, size, {
        alarm: { state, budgetLeft: left },
        t: performance.now() / 1000,
        ringing,
        still,
      });
    };
    paint();
    if (still || (state !== 'ticking' && !ringing)) return;
    const timer = window.setInterval(paint, ringing ? 60 : 500);
    return () => window.clearInterval(timer);
  }, [state, left, size, ringing]);

  if (state === 'none') return null;
  return (
    <canvas
      ref={canvas}
      className={`wfb-clock${className ? ` ${className}` : ''}`}
      data-state={state}
      data-ringing={ringing || undefined}
      style={{ width: size, height: size }}
      role="img"
      aria-label={alarm.text}
      {...tip(alarm.text)}
    />
  );
}
