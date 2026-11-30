export interface Spot {
  x: number;
  y: number;
  r: number;
}

export function spotAround(head: { x: number; y: number }, feet: { x: number; y: number }): Spot {
  const x = (head.x + feet.x) / 2;
  const y = (head.y + feet.y) / 2;
  const half = Math.hypot(head.x - feet.x, head.y - feet.y) / 2;
  return { x, y, r: Math.max(72, half * 1.5 + 40) };
}

export function veilMask(spots: readonly Spot[]): string {
  return spots
    .map((s) => {
      const x = Math.round(s.x);
      const y = Math.round(s.y);
      const inner = Math.round(s.r * 0.62);
      const outer = Math.round(s.r);
      return `radial-gradient(circle at ${x}px ${y}px, transparent ${inner}px, black ${outer}px)`;
    })
    .join(', ');
}

export function dimMask(circles: readonly Spot[], alpha = 0.28): string {
  return circles
    .map((c) => {
      const r = Math.round(c.r);
      return `radial-gradient(circle at ${Math.round(c.x)}px ${Math.round(c.y)}px, rgba(0, 0, 0, ${alpha}) ${r}px, black ${r + 2}px)`;
    })
    .join(', ');
}
