// draws the armed alarm clock (Workflows v2, A7) on a 2D canvas

import type { AlarmView } from '@shared/workflowAlarm';
import { CSS_VARS } from '../../shared/theme/tokens';

const color = (name: string): string => CSS_VARS[name] ?? '#000000';

export interface ClockLook {
  alarm: Pick<AlarmView, 'state' | 'budgetLeft'>;
  t: number;
  ringing?: boolean;
  still?: boolean;
  clear?: boolean;
}

// The pie's colour: green with plenty left, amber when low, red when nothing is left.
export function pieColor(budgetLeft: number): string {
  if (budgetLeft <= 0.001) return color('--st-error');
  return budgetLeft < 0.34 ? color('--st-waiting') : color('--st-done');
}

export function drawAlarmClock(ctx: CanvasRenderingContext2D, size: number, look: ClockLook): void {
  const s = size;
  const cx = s / 2;
  const cy = s * 0.55;
  const line = Math.max(1, s * 0.035);
  const ink = color('--c-ink');
  ctx.save();
  if (look.clear !== false) ctx.clearRect(0, 0, s, s);
  const shake = look.ringing && !look.still ? Math.sin(look.t * 62) * 0.12 : 0;
  ctx.translate(cx, cy);
  ctx.rotate(shake);
  ctx.translate(-cx, -cy);
  ctx.lineWidth = line;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = ink;

  // legs
  ctx.fillStyle = ink;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + side * s * 0.18, cy + s * 0.3);
    ctx.lineTo(cx + side * s * 0.27, cy + s * 0.44);
    ctx.lineTo(cx + side * s * 0.21, cy + s * 0.45);
    ctx.lineTo(cx + side * s * 0.12, cy + s * 0.33);
    ctx.closePath();
    ctx.fill();
  }
  // bells and the little hammer between them
  ctx.fillStyle = color('--env-wood-dark');
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(cx + side * s * 0.25, cy - s * 0.3);
    ctx.rotate(side * 0.62);
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.13, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  ctx.beginPath();
  ctx.moveTo(cx, cy - s * 0.36);
  ctx.lineTo(cx, cy - s * 0.43);
  ctx.stroke();

  // body
  ctx.fillStyle = color('--accent-coral');
  ctx.beginPath();
  ctx.arc(cx, cy, s * 0.33, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // face
  const faceR = s * 0.255;
  ctx.fillStyle = color('--env-paper');
  ctx.beginPath();
  ctx.arc(cx, cy, faceR, 0, Math.PI * 2);
  ctx.fill();
  // budget pie
  const left = Math.max(0, Math.min(1, look.alarm.budgetLeft));
  if (left > 0.001) {
    ctx.fillStyle = pieColor(left);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, faceR * 0.82, -Math.PI / 2, -Math.PI / 2 + left * Math.PI * 2, false);
    ctx.closePath();
    ctx.fill();
  }
  ctx.lineWidth = line * 0.6;
  ctx.beginPath();
  ctx.arc(cx, cy, faceR * 0.82, 0, Math.PI * 2);
  ctx.stroke();
  // ticks
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const inner = faceR * (i % 3 === 0 ? 0.88 : 0.93);
    ctx.beginPath();
    ctx.moveTo(cx + Math.sin(a) * inner, cy - Math.cos(a) * inner);
    ctx.lineTo(cx + Math.sin(a) * faceR * 0.99, cy - Math.cos(a) * faceR * 0.99);
    ctx.stroke();
  }
  ctx.lineWidth = line;
  if (look.alarm.state === 'ticking') {
    // the second hand steps once a second; a still clock shows it at 12
    const step = look.still ? 0 : Math.floor(look.t) % 60;
    const a = (step / 60) * Math.PI * 2;
    ctx.strokeStyle = color('--st-error');
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.sin(a) * faceR * 0.86, cy - Math.cos(a) * faceR * 0.86);
    ctx.stroke();
    ctx.strokeStyle = ink;
  }
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.arc(cx, cy, line * 1.1, 0, Math.PI * 2);
  ctx.fill();

  if (look.alarm.state === 'zzz') {
    // a soft cover over the face with sleeping z's
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = color('--c-panel');
    ctx.beginPath();
    ctx.arc(cx, cy, faceR * 1.02, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = color('--st-thinking-deep');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const font = (px: number) => `650 ${Math.round(px)}px ${color('--font-ui') || 'sans-serif'}`;
    ctx.font = font(s * 0.17);
    ctx.fillText('z', cx - s * 0.1, cy + s * 0.09);
    ctx.font = font(s * 0.21);
    ctx.fillText('z', cx + s * 0.02, cy - s * 0.01);
    ctx.font = font(s * 0.25);
    ctx.fillText('Z', cx + s * 0.13, cy - s * 0.12);
  }
  ctx.restore();

  if (look.ringing) {
    // ring marks either side of the bells
    ctx.save();
    ctx.strokeStyle = color('--st-waiting');
    ctx.lineWidth = line;
    ctx.lineCap = 'round';
    const phase = look.still ? 0 : Math.floor(look.t * 6) % 2;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 2; i++) {
        const r = s * (0.36 + i * 0.09 + phase * 0.03);
        ctx.beginPath();
        ctx.arc(
          cx + side * s * 0.02,
          cy - s * 0.12,
          r,
          side < 0 ? Math.PI * 1.02 : -Math.PI * 0.18,
          side < 0 ? Math.PI * 1.18 : -Math.PI * 0.02,
        );
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}
