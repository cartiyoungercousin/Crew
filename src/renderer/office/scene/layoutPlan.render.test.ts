import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decorSpots, loftRect } from './decorSlots';
import { layoutOffice, type OfficeLayout } from './deskLayout';
import type { Rect } from './navGrid';

const OUT = process.env.LAYOUT_PLAN_OUT;

/** [agents, grow metres]: a level 1 room grows 0, a level 10 room 5 */
export const PLAN_SCENARIOS: readonly [number, number][] = [
  [1, 0],
  [3, 0],
  [7, 0],
  [12, 0],
  [3, 5],
  [7, 2],
  [7, 5],
  [12, 5],
];

const COLORS: Record<string, string> = {
  desk: '#c98a4b',
  seat: '#2f6fd6',
  sofa: '#d98ca0',
  beanbag: '#8a6fd6',
  rug: '#9cc7b4',
  coffeeCounter: '#7b5a3a',
  plant: '#4f9a52',
  globe: '#3c8fb0',
  whiteboard: '#bbbbbb',
  floor: '#f3ead9',
  grown: '#e8dcc4',
};

const iso = (x: number, z: number): [number, number] => [(x - z) * 30, (x + z) * 15];

function poly(r: Rect, fill: string, opacity = 1, stroke = '#00000055'): string {
  const pts = [
    iso(r.minX, r.minZ),
    iso(r.maxX, r.minZ),
    iso(r.maxX, r.maxZ),
    iso(r.minX, r.maxZ),
  ]
    .map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`)
    .join(' ');
  return `<polygon points="${pts}" fill="${fill}" fill-opacity="${opacity}" stroke="${stroke}" stroke-width="0.8"/>`;
}

export function planSvg(layout: OfficeLayout, title: string): string {
  const parts: string[] = [];
  const floor: Rect = { minX: 0, minZ: 0, maxX: layout.width, maxZ: layout.depth };
  parts.push(poly(floor, COLORS.grown!));
  parts.push(
    poly({ minX: 0, minZ: 0, maxX: layout.baseWidth, maxZ: layout.baseDepth }, COLORS.floor!),
  );
  // walls along x = 0 and z = 0
  const [ax, ay] = iso(0, 0);
  const [bx, by] = iso(layout.width, 0);
  const [cx, cy] = iso(0, layout.depth);
  parts.push(
    `<polyline points="${cx},${cy} ${ax},${ay} ${bx},${by}" fill="none" stroke="#5b4636" stroke-width="4"/>`,
  );
  if (layout.grow.x > 0 && layout.grow.z > 0) {
    const loft = loftRect(layout);
    parts.push(poly(loft, '#b98d5c', 0.55));
  }
  // the decor floor spots the user can fill (faint outlines)
  for (const s of decorSpots(layout)) {
    if (s.kind !== 'floor' || !s.rect) continue;
    parts.push(poly(s.rect, 'none', 1, '#8a7a6088'));
  }
  for (const f of layout.furniture) {
    if (f.kind === 'rug') {
      const r = f.radius ?? 1;
      parts.push(
        poly(
          {
            minX: f.position.x - r,
            maxX: f.position.x + r,
            minZ: f.position.z - r * 0.6,
            maxZ: f.position.z + r * 0.6,
          },
          COLORS.rug!,
          0.6,
        ),
      );
    }
  }
  for (const f of layout.furniture) {
    if (!f.footprint) continue;
    parts.push(poly(f.footprint, COLORS[f.kind] ?? '#a89f91'));
  }
  for (const s of layout.slots) {
    parts.push(poly(s.footprint, COLORS.desk!));
    const [sx, sy] = iso(s.seat.x, s.seat.z);
    parts.push(`<circle cx="${sx}" cy="${sy}" r="5" fill="${COLORS.seat}"/>`);
    // which way the seated agent faces (yaw 0 faces +z, PI/2 faces +x)
    const [fx, fy] = iso(s.seat.x + Math.sin(s.seat.yaw) * 0.45, s.seat.z + Math.cos(s.seat.yaw) * 0.45);
    parts.push(`<line x1="${sx}" y1="${sy}" x2="${fx}" y2="${fy}" stroke="${COLORS.seat}" stroke-width="2.5"/>`);
  }
  for (const l of layout.lounge) {
    const [sx, sy] = iso(l.seat.x, l.seat.z);
    parts.push(`<circle cx="${sx}" cy="${sy}" r="5" fill="#e0662f"/>`);
  }
  const xs = [iso(0, layout.depth)[0], iso(layout.width, 0)[0]];
  const ys = [iso(0, 0)[1], iso(layout.width, layout.depth)[1]];
  const pad = 30;
  const vb = `${xs[0]! - pad} ${ys[0]! - pad - 20} ${xs[1]! - xs[0]! + 2 * pad} ${ys[1]! - ys[0]! + 2 * pad + 20}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${(xs[1]! - xs[0]! + 2 * pad).toFixed(0)}"><text x="${xs[0]! - pad + 6}" y="${ys[0]! - pad - 4}" font-family="sans-serif" font-size="14">${title} (${layout.width} x ${layout.depth})</text>${parts.join('')}</svg>`;
}

describe('layout plan drawings', () => {
  it.skipIf(!OUT)('writes one SVG per scenario and a contact sheet', () => {
    mkdirSync(OUT!, { recursive: true });
    const cells: string[] = [];
    for (const [agents, grow] of PLAN_SCENARIOS) {
      const layout = layoutOffice(agents, { grow: { x: grow, z: grow } });
      const name = `plan-${agents}a-grow${grow}.svg`;
      const svg = planSvg(layout, `${agents} agents, grown ${grow} m`);
      writeFileSync(join(OUT!, name), svg);
      cells.push(`<div style="display:inline-block;margin:6px;vertical-align:top">${svg}</div>`);
    }
    writeFileSync(join(OUT!, 'plans.html'), `<html><body style="background:#fff">${cells.join('')}</body></html>`);
    expect(cells.length).toBe(PLAN_SCENARIOS.length);
  });
});
