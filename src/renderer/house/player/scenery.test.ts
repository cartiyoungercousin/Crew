// The pure parts around first person (Crew House C6)

import { BoxGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { ARC_COUNT, ARC_GAP, STRAIGHT_END } from '@shared/house/streetscape';
import { generateCulDeSac } from '@shared/house/neighborhood';
import { isShell } from '../world/LevelBuilder';
import { roadHoles } from '../world/Terrain';
import { leafKeyCandidates, leafKeyFor } from './DoorLeaves';
import { HudStore, INITIAL_HUD } from './hud';
import { skyFor } from './skyPalette';
import { StepStones } from './StepStones';

describe('the sky of first person', () => {
  it('is blue by day, a deep blue with stars at night, warm at dawn and dusk, for any hour', () => {
    const noon = skyFor(12);
    const night = skyFor(1);
    expect(noon.stars).toBe(0);
    expect(night.stars).toBe(1);
    expect(night.night).toBe(1);
    expect(noon.night).toBe(0);
    expect(noon.sunDir[1]).toBeGreaterThan(0.8); // the sun is high at noon
    expect(skyFor(18.2).horizon).not.toBe(noon.horizon);
    for (const h of [-3, 0, 5.9, 6.1, 17.9, 19.5, 23.99, 24, 48, NaN]) {
      const s = skyFor(h);
      expect(s.zenith).toMatch(/^#[0-9A-F]{6}$/);
      expect(s.fog).toMatch(/^#[0-9A-F]{6}$/);
      expect(Math.hypot(...s.sunDir)).toBeCloseTo(1, 6);
    }
  });

  it('changes smoothly: no jump between neighbouring minutes', () => {
    const hex = (c: string): number[] => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    for (let h = 0; h < 24; h += 1 / 60) {
      const a = hex(skyFor(h).horizon);
      const b = hex(skyFor(h + 1 / 60).horizon);
      expect(Math.max(...a.map((v, i) => Math.abs(v - (b[i] as number)))), `at ${h}`).toBeLessThan(
        10,
      );
    }
  });
});

describe('the street shows through the lawn', () => {
  const hood = generateCulDeSac('crew-house-v1');
  const holes = roadHoles(hood);

  const inside = (poly: { x: number; z: number }[], x: number, z: number): boolean => {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const p = poly[i]!;
      const q = poly[j]!;
      if (p.z > z !== q.z > z && x < ((q.x - p.x) * (z - p.z)) / (q.z - p.z) + p.x) hit = !hit;
    }
    return hit;
  };

  it('is one hole: the straight road joined to the whole turnaround disc (the mouth was buried under the lawn)', () => {
    expect(holes.length).toBe(1);
    const poly = holes[0]!;
    const c = hood.turnaround.center;
    const half = hood.street.width / 2;
    // every corner is on the band's edge or on the disc's rim
    for (const p of poly) {
      const onBand = p.x === 0 || Math.abs(Math.abs(p.z) - half) < 1e-6;
      const onRim =
        Math.abs(Math.hypot(p.x - c.x, p.z - c.z) - (hood.turnaround.roadRadius - 0.1)) < 1e-6;
      expect(onBand || onRim).toBe(true);
    }
    // the straight road, the mouth pieces (STRAIGHT_END to the island curb) and the ring road all
    // show
    expect(inside(poly, 50, 0)).toBe(true);
    expect(inside(poly, STRAIGHT_END + 4, 0)).toBe(true);
    expect(inside(poly, c.x - 18, 0)).toBe(true);
    expect(inside(poly, c.x + 18, 3)).toBe(true);
    expect(inside(poly, c.x - 18, 6)).toBe(true); // the ring's wedge beside the mouth
    expect(inside(poly, 50, half + 1)).toBe(false);
    expect(inside(poly, c.x + 30, 0)).toBe(false);
    expect(ARC_COUNT).toBe(24);
    expect(ARC_GAP.size).toBe(3);
  });
});

describe('which pieces are the outside of a building', () => {
  const piece = (cls: string, exterior: boolean | null, id = 'x', roof = false) =>
    ({
      cls,
      id,
      roof,
      cut: exterior === null ? undefined : { exterior, nx: 0, nz: 0 },
    }) as Parameters<typeof isShell>[0];
  it('exterior walls, windows, roofs and glass rails are; floors, partitions and stairs are not', () => {
    expect(isShell(piece('wall', true))).toBe(true);
    expect(isShell(piece('window', true))).toBe(true);
    expect(isShell(piece('wall', false))).toBe(false);
    expect(isShell(piece('floor', null))).toBe(false);
    expect(isShell(piece('roof', null, 'roofTile200', true))).toBe(true);
    expect(isShell(piece('rail', null, 'glassRail200'))).toBe(true);
    expect(isShell(piece('rail', null, 'rail200'))).toBe(false);
    expect(isShell(piece('deck', null))).toBe(true);
    expect(isShell(piece('pool', null))).toBe(true);
  });
});

describe('door leaves', () => {
  it('every style with a front door of its own uses it on the outside (single and double); interior doors take the interior set', () => {
    expect(leafKeyFor('cottage', { module: 'd100', exterior: true })).toBe('cottage/doorFront');
    expect(leafKeyFor('villa', { module: 'd100', exterior: true })).toBe('villa/doorModern');
    expect(leafKeyFor('tower', { module: 'd100', exterior: true })).toBe('tower/doorFront');
    expect(leafKeyFor('house', { module: 'd200', exterior: true })).toBe('house/doorFront');
    expect(leafKeyFor('villa', { module: 'd200', exterior: true })).toBe('villa/doorModern');
    expect(leafKeyFor('castle', { module: 'd200', exterior: false })).toBe('castle/doorFront');
    expect(leafKeyFor('villa', { module: 'd100', exterior: false })).toBe('interior/dl100');
    expect(leafKeyFor('skyscraper', { module: 'd200', exterior: true })).toBe('interior/dl200');
    expect(leafKeyCandidates('villa')).toContain('villa/doorModern');
    expect(leafKeyCandidates('cottage')).toContain('interior/dl100');
  });
});

describe('the steps in front of the doors', () => {
  it('are one merged mesh', () => {
    const steps = new StepStones([
      { x: 1, z: 1, hx: 0.65, hz: 0.2, yaw: 0, y0: -0.4, y1: 0 },
      { x: 1, z: 0.6, hx: 0.65, hz: 0.2, yaw: 0, y0: -0.4, y1: -0.1 },
    ]);
    expect(steps.group.children.length).toBe(1);
    const g = (steps.group.children[0] as unknown as { geometry: BoxGeometry }).geometry;
    expect(g.attributes.position?.count).toBe(48);
    steps.dispose();
    expect(new StepStones([]).group.children.length).toBe(0);
  });
});

describe('the HUD store', () => {
  it('tells listeners only when something changed (the player writes it every frame)', () => {
    const hud = new HudStore();
    let heard = 0;
    hud.subscribe(() => heard++);
    hud.set({ heading: 90 });
    hud.set({ heading: 90 });
    hud.set({ wheel: { open: false, slot: null } });
    hud.set({ prompt: { key: 'E', text: 'Sit' } });
    hud.set({ prompt: { key: 'E', text: 'Sit' } });
    expect(heard).toBe(2);
    expect(hud.getState().prompt).toEqual({ key: 'E', text: 'Sit' });
    expect(INITIAL_HUD.prompt).toBeNull(); // the initial state is never mutated
  });
});
