import { describe, expect, it } from 'vitest';
import { LIGHTING_PRESETS, type TimeOfDayName } from '../../../shared/theme/sceneTokens';
import { DESK_SIZE, DESK_TEMPLATE_CENTER, DESK_TOP_Y, layoutOffice } from '../deskLayout';
import { WINDOW_WIDTH, WINDOW_Y0, WINDOW_Y1 } from '../wallTrim';
import {
  LAMP_REACH,
  chairFootprint,
  commonsPools,
  deskFootprint,
  deskPoint,
  floorLampPools,
  furnitureFootprints,
  lampLights,
  lampPool,
  monitorDeskGlow,
  monitorFloorGlow,
  type DeskLamp,
} from './lightPlan';
import { MAX_AUTO_STEP, lightDetailFor, lookForStep } from './quality';
import {
  MOTE_COUNT,
  beamFaces,
  beamIntensity,
  beamPoint,
  floorPoint,
  hash01,
  moteState,
  patchCorners,
  patchExtent,
  patchIntensity,
  sunShift,
  type WindowRect,
} from './sunLight';
import { mixAtmosphere, mixPresets } from './timeOfDay';

const PERIODS: TimeOfDayName[] = ['morning', 'day', 'golden', 'night'];
const WIN: WindowRect = { z0: 3.0, z1: 3.0 + WINDOW_WIDTH, y0: WINDOW_Y0, y1: WINDOW_Y1 };

describe('sun through the window', () => {
  it('shifts a ray along the floor by how far it drops: low sun, long reach', () => {
    const noon = sunShift(LIGHTING_PRESETS.day.keyOffset);
    const golden = sunShift(LIGHTING_PRESETS.golden.keyOffset);
    expect(noon.sx).toBeCloseTo(7 / 9);
    expect(noon.sz).toBeCloseTo(-2.5 / 9);
    expect(golden.sx).toBeCloseTo(2);
    expect(golden.sx).toBeGreaterThan(noon.sx);
  });

  it('lands a ray through the window plane at its own height on the floor', () => {
    const key = LIGHTING_PRESETS.morning.keyOffset;
    const p = floorPoint(key, 4, 1.5);
    expect(p.x).toBeCloseTo((8 / 6) * 1.5);
    expect(p.z).toBeCloseTo(4 - (4 / 6) * 1.5);
    expect(floorPoint(key, 4, 0)).toEqual({ x: 0, z: 4 });
  });

  it('survives a sun on the horizon (no infinite patch)', () => {
    const p = floorPoint([-9, 0, 1], 4, 2);
    expect(Number.isFinite(p.x)).toBe(true);
    expect(Number.isFinite(p.z)).toBe(true);
  });

  it('puts the patch inside the room: past the wall, sill edge nearer the wall than the lintel edge', () => {
    for (const name of PERIODS) {
      const c = patchCorners(LIGHTING_PRESETS[name].keyOffset, WIN);
      expect(c).toHaveLength(4);
      for (const [x] of c) expect(x).toBeGreaterThan(0);
      const [a, b, far1, far0] = [c[0]!, c[1]!, c[2]!, c[3]!];
      expect(a[0]).toBeLessThan(far0[0]);
      expect(b[0]).toBeLessThan(far1[0]);
      // the window is as wide as the patch is along the wall
      expect(Math.abs(b[1] - a[1])).toBeCloseTo(WINDOW_WIDTH);
    }
  });

  it('reaches farther into the room at golden hour than at noon', () => {
    const noon = patchExtent(LIGHTING_PRESETS.day.keyOffset, WIN);
    const golden = patchExtent(LIGHTING_PRESETS.golden.keyOffset, WIN);
    expect(golden.x1).toBeGreaterThan(noon.x1);
    expect(golden.depth).toBeGreaterThan(noon.depth);
  });

  it('carries the beam from the window (x = 0) to the patch on the floor', () => {
    const key = LIGHTING_PRESETS.golden.keyOffset;
    const at = beamPoint(key, WIN, 0.5, 1, 0);
    expect(at[0]).toBeCloseTo(0);
    expect(at[1]).toBeCloseTo(WINDOW_Y1);
    const onFloor = beamPoint(key, WIN, 1, 1, 1);
    const hit = floorPoint(key, WIN.z1, WIN.y1);
    expect(onFloor[1]).toBeCloseTo(0);
    expect(onFloor[0]).toBeCloseTo(hit.x);
    expect(onFloor[2]).toBeCloseTo(hit.z);
  });

  it('builds four beam faces that stay in the room, above the floor', () => {
    const faces = beamFaces(LIGHTING_PRESETS.morning.keyOffset, WIN);
    expect(faces).toHaveLength(4);
    for (const f of faces) {
      expect(f.corners).toHaveLength(4);
      expect(f.uv).toHaveLength(4);
      for (const [x, y] of f.corners) {
        expect(x).toBeGreaterThanOrEqual(-1e-9);
        expect(y).toBeGreaterThanOrEqual(-1e-9);
      }
    }
  });
});

describe('the picture of the patch and the beam', () => {
  it('is dark outside the window and light in the panes, with the mullions between them', () => {
    expect(patchIntensity(0, 0.5)).toBe(0);
    expect(patchIntensity(0.5, 1)).toBeLessThan(0.05);
    const pane = patchIntensity(0.25, 0.25);
    expect(pane).toBeGreaterThan(0.6);
    expect(patchIntensity(0.5, 0.25)).toBeLessThan(pane * 0.5); // the vertical mullion
    expect(patchIntensity(0.25, 0.5)).toBeLessThan(pane * 0.5); // the horizontal one
  });

  it('stays within 0..1 everywhere', () => {
    for (let i = 0; i <= 20; i++)
      for (let j = 0; j <= 20; j++) {
        const p = patchIntensity(i / 20, j / 20);
        const b = beamIntensity(i / 20, j / 20);
        expect(p).toBeGreaterThanOrEqual(0);
        expect(p).toBeLessThanOrEqual(1);
        expect(b).toBeGreaterThanOrEqual(0);
        expect(b).toBeLessThanOrEqual(1);
      }
  });

  it('keeps the beam off the glass and off the floor: clear at both ends, softest at the sides', () => {
    expect(beamIntensity(0.5, 0)).toBe(0);
    expect(beamIntensity(0.5, 1)).toBe(0);
    expect(beamIntensity(0, 0.4)).toBe(0);
    expect(beamIntensity(0.5, 0.35)).toBeGreaterThan(0.3);
    expect(beamIntensity(0.5, 0.05)).toBeLessThan(0.05);
  });
});

describe('dust motes', () => {
  it('hashes to 0..1 and is repeatable', () => {
    for (let i = 0; i < 50; i++) {
      const h = hash01(i, 3);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(1);
      expect(hash01(i, 3)).toBe(h);
    }
    expect(hash01(1, 1)).not.toBe(hash01(2, 1));
  });

  it('is a pure function of the clock: the same time gives the same motes, so a paused clock freezes them', () => {
    for (let i = 0; i < MOTE_COUNT; i++)
      expect(moteState(i, MOTE_COUNT, 123.4, 1)).toEqual(moteState(i, MOTE_COUNT, 123.4, 1));
  });

  it('stays in the beam, never pops in or out, and drifts', () => {
    for (let i = 0; i < MOTE_COUNT; i++)
      for (let t = 0; t < 600; t += 7.3) {
        const m = moteState(i, MOTE_COUNT, t, 1);
        for (const v of [m.a, m.b, m.s, m.alpha]) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
        // invisible at both ends of its pass
        if (m.s < 0.01 || m.s > 0.99) expect(m.alpha).toBeLessThan(0.05);
      }
    const early = moteState(2, MOTE_COUNT, 0, 1);
    const later = moteState(2, MOTE_COUNT, 20, 1);
    expect(later.s).not.toBeCloseTo(early.s, 3);
  });

  it('shows only as many motes as the share says, the rest fade out', () => {
    let seen = 0;
    for (let i = 0; i < MOTE_COUNT; i++) if (moteState(i, MOTE_COUNT, 31, 0).alpha > 0) seen++;
    expect(seen).toBe(0);
    const half = moteState(MOTE_COUNT - 1, MOTE_COUNT, 31, 0.5);
    expect(half.alpha).toBe(0);
    const another = moteState(0, MOTE_COUNT, 31, 0.5);
    // mote 0 is within the first half of the pool: it is not faded by the share (only by its own
    // pass)
    expect(another.alpha).toBeGreaterThanOrEqual(0);
  });

  it('gives another window other motes', () => {
    expect(moteState(3, MOTE_COUNT, 50, 1, 0).a).not.toBe(moteState(3, MOTE_COUNT, 50, 1, 1).a);
  });
});

describe('ground light plan', () => {
  const layout = layoutOffice(6);

  it('turns a desk point into a world point with the desk turned half a circle', () => {
    const desk = { x: 5, z: 7, yaw: Math.PI };
    const p = deskPoint(desk, 0.55, 2.2);
    expect(p.x).toBeCloseTo(5 - 0.55);
    expect(p.z).toBeCloseTo(7 - 2.2);
    const unturned = deskPoint({ x: 5, z: 7, yaw: 0 }, 0.55, 2.2);
    expect(unturned.x).toBeCloseTo(5.55);
    expect(unturned.z).toBeCloseTo(9.2);
  });

  it('puts a desk shadow on the desk top, as big as the desk', () => {
    const desk = { x: 5, z: 7, yaw: Math.PI };
    const f = deskFootprint(desk);
    const c = deskPoint(desk, DESK_TEMPLATE_CENTER.x, DESK_TEMPLATE_CENTER.z);
    expect(f.x).toBeCloseTo(c.x);
    expect(f.z).toBeCloseTo(c.z);
    expect(f.hx).toBeCloseTo(DESK_SIZE.w / 2);
    expect(f.hz).toBeCloseTo(DESK_SIZE.d / 2);
    expect(f.yaw).toBe(Math.PI);
  });

  it('gives a chair a soft round shadow', () => {
    const f = chairFootprint(2, 3);
    expect(f.hx).toBe(f.hz);
    expect(f.round).toBe(f.hx);
    expect(f.strength).toBeGreaterThan(0);
  });

  it('shades the furniture that stands on the floor and nothing that hangs on a wall', () => {
    const fps = furnitureFootprints(layout);
    expect(fps.length).toBeGreaterThan(5);
    for (const f of fps) {
      expect(f.hx).toBeGreaterThan(0);
      expect(f.hz).toBeGreaterThan(0);
      expect(f.round).toBeGreaterThanOrEqual(0);
      expect(f.round).toBeLessThanOrEqual(Math.min(f.hx, f.hz) + 1e-9);
      expect(f.strength).toBeGreaterThan(0);
      expect(f.strength).toBeLessThanOrEqual(1);
      expect(Number.isFinite(f.x + f.z)).toBe(true);
    }
    const wallKinds = new Set(['whiteboard', 'corkboard', 'clock', 'wallArt', 'mailSlot', 'rug']);
    const shaded = layout.furniture.filter((f) => f.footprint && !wallKinds.has(f.kind));
    expect(fps.length).toBeLessThanOrEqual(shaded.length);
  });

  it('puts one pool under each floor lamp, as wide as the lamp is big', () => {
    const lamps = layout.furniture.filter((f) => f.kind === 'floorLamp');
    const pools = floorLampPools(layout);
    expect(pools).toHaveLength(lamps.length);
    pools.forEach((p, i) => {
      expect(p.x).toBe(lamps[i]!.position.x);
      expect(p.z).toBe(lamps[i]!.position.z);
      expect(p.rx).toBeCloseTo(1.5 * lamps[i]!.scale);
    });
  });

  it('keeps a desk lamp pool near its desk and the monitor glow on the desk top', () => {
    const desk = { x: 4, z: 3, yaw: Math.PI };
    const pool = lampPool(desk);
    expect(Math.hypot(pool.x - desk.x, pool.z - desk.z)).toBeLessThan(3);
    expect(pool.y).toBeLessThan(0.1);
    const glow = monitorDeskGlow(desk);
    expect(glow.y).toBeGreaterThan(DESK_TOP_Y);
    expect(glow.y).toBeLessThan(DESK_TOP_Y + 0.05);
    const floor = monitorFloorGlow(desk);
    expect(floor.y).toBeLessThan(0.1);
    expect(floor.strength).toBeLessThan(glow.strength + 1e-9);
  });
});

describe('the pods’ light', () => {
  const lampsOf = (n: number): DeskLamp[] =>
    layoutOffice(n).slots.map((s) => {
      const p = deskPoint(s.transform, 0.2, 1.52);
      return { x: p.x, y: DESK_TOP_Y + 0.05, z: p.z, yaw: s.transform.yaw };
    });

  it('gives each pod one warm pool on its commons, and a room without a pod none', () => {
    expect(commonsPools(layoutOffice(0))).toEqual([]);
    expect(commonsPools(layoutOffice(1))).toEqual([]);
    for (const [n, pods] of [
      [2, 1],
      [4, 1],
      [7, 2],
      [12, 3],
    ] as const) {
      const layout = layoutOffice(n);
      const pools = commonsPools(layout);
      expect(pools).toHaveLength(pods);
      for (const p of pools) {
        // the pool lies on the floor inside the room, in the square its pod's two arms wrap round
        expect(p.y).toBeLessThan(0.1);
        expect(p.x).toBeGreaterThan(0);
        expect(p.z).toBeGreaterThan(0);
        expect(p.x).toBeLessThan(layout.width);
        expect(p.z).toBeLessThan(layout.depth);
        expect(p.strength).toBeGreaterThan(0);
        expect(p.strength).toBeLessThanOrEqual(1);
        const near = layout.slots.filter((s) => Math.hypot(s.center.x - p.x, s.center.z - p.z) < 4);
        expect(near.length).toBeGreaterThan(0);
      }
    }
  });

  it('gives every desk its own lamp light while there are lights enough (the look the desks always had)', () => {
    for (const n of [1, 3, 8]) {
      const lamps = lampsOf(n);
      const lights = lampLights(lamps, 8);
      expect(lights).toHaveLength(n);
      lights.forEach((l, i) => {
        expect(l.x).toBe(lamps[i]!.x);
        expect(l.z).toBe(lamps[i]!.z);
        expect(l.reach).toBe(LAMP_REACH);
        expect(l.power).toBe(1);
      });
    }
  });

  it('lights every desk of a full room: two desks of an arm share a light when there are more desks than lights', () => {
    for (const n of [9, 10, 11, 12]) {
      const lamps = lampsOf(n);
      const lights = lampLights(lamps, 8);
      expect(lights.length).toBeLessThanOrEqual(8);
      // every desk lamp is within the reach of a light, well inside it (the light is strong at the
      // desk)
      for (const lamp of lamps) {
        const reached = lights.some(
          (l) => Math.hypot(l.x - lamp.x, l.y - lamp.y, l.z - lamp.z) < l.reach * 0.5,
        );
        expect(reached).toBe(true);
      }
    }
    // a full room: one light per arm, all of them shared
    const full = lampLights(lampsOf(12), 8);
    expect(full).toHaveLength(6);
    for (const l of full) {
      expect(l.reach).toBeGreaterThan(LAMP_REACH);
      expect(l.power).toBeGreaterThan(1);
    }
  });
});

describe('the quality ladder for the room light', () => {
  it('draws less at every automatic step and never raises it again', () => {
    const levels = [0, 1, 2, 3].map((s) => lookForStep(s).light);
    expect(levels).toEqual([3, 2, 1, 0]);
    for (let i = 1; i < levels.length; i++) expect(levels[i]!).toBeLessThan(levels[i - 1]!);
    expect(lookForStep(MAX_AUTO_STEP).light).toBe(0);
  });

  it('follows the step for a high setting and the quality for a manual one; desk mode draws only the contact shadows', () => {
    expect(lightDetailFor('high', 'high', 0, false)).toBe(3);
    expect(lightDetailFor('high', 'high', 1, false)).toBe(2);
    expect(lightDetailFor('high', 'low', 2, false)).toBe(1);
    expect(lightDetailFor('high', 'low', 3, false)).toBe(0);
    expect(lightDetailFor('low', 'low', 0, false)).toBe(1);
    expect(lightDetailFor('low', 'off', 0, false)).toBe(0);
    expect(lightDetailFor('off', 'off', 0, false)).toBe(0);
    expect(lightDetailFor('high', 'high', 0, true)).toBe(0);
  });
});

describe('atmosphere presets', () => {
  it('has a complete atmosphere for every time of day', () => {
    for (const name of PERIODS) {
      const a = LIGHTING_PRESETS[name].atmosphere;
      for (const hex of [a.sun, a.grade.tint, a.grade.shadow, a.grade.highlight])
        expect(hex).toMatch(/^#[0-9A-F]{6}$/i);
      for (const v of [
        a.patch,
        a.beam,
        a.motes,
        a.shade,
        a.monitor,
        a.grade.shadowLift,
        a.grade.highlightAmount,
      ]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });

  it('keeps the grade restrained: contrast near 1, a light touch of tone', () => {
    for (const name of PERIODS) {
      const g = LIGHTING_PRESETS[name].atmosphere.grade;
      expect(g.contrast).toBeGreaterThanOrEqual(1);
      expect(g.contrast).toBeLessThanOrEqual(1.08);
      expect(g.highlightAmount).toBeLessThanOrEqual(0.1);
      expect(g.shadowLift).toBeLessThanOrEqual(0.1);
    }
  });

  it('tells night from day: moonlight is faint and has no dust, the monitors glow, the corners are darker', () => {
    const night = LIGHTING_PRESETS.night.atmosphere;
    for (const name of ['morning', 'day', 'golden'] as const) {
      const a = LIGHTING_PRESETS[name].atmosphere;
      expect(night.patch).toBeLessThan(a.patch / 3);
      expect(night.motes).toBe(0);
      expect(a.motes).toBeGreaterThan(0.5);
      expect(night.monitor).toBeGreaterThan(a.monitor);
      expect(night.shade).toBeGreaterThan(a.shade);
    }
    expect(LIGHTING_PRESETS.golden.atmosphere.patch).toBeGreaterThan(
      LIGHTING_PRESETS.day.atmosphere.patch,
    );
  });

  it('mixes numbers and colours across a cross-fade, reaching both ends', () => {
    const a = LIGHTING_PRESETS.day.atmosphere;
    const b = LIGHTING_PRESETS.night.atmosphere;
    expect(mixAtmosphere(a, b, 0)).toEqual(a);
    expect(mixAtmosphere(a, b, 1)).toEqual(b);
    const mid = mixAtmosphere(a, b, 0.5);
    expect(mid.patch).toBeCloseTo((a.patch + b.patch) / 2);
    expect(mid.motes).toBeCloseTo(a.motes / 2);
    expect(mid.grade.contrast).toBeCloseTo((a.grade.contrast + b.grade.contrast) / 2);
    expect(mixAtmosphere(a, b, 7)).toEqual(b);
  });

  it('carries the atmosphere through a preset mix', () => {
    const mid = mixPresets(LIGHTING_PRESETS.golden, LIGHTING_PRESETS.night, 0.5);
    expect(mid.atmosphere.monitor).toBeCloseTo(
      (LIGHTING_PRESETS.golden.atmosphere.monitor + 1) / 2,
    );
  });
});
