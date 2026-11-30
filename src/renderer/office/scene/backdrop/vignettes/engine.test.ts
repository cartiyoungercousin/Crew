import { describe, expect, it } from 'vitest';
import { CLOUD_TERRACE, STAGES, laneWorld, type LaneWorld, type StageId } from '../theme';
import {
  compile,
  drawRun,
  evalActor,
  lanePoint,
  newActorState,
  runFade,
  type ActorState,
  type DrawContext,
  type PoseSink,
} from './engine';
import type { Run } from './scheduler';
import type { VignetteDef } from './types';

const lanes = Object.fromEntries(
  STAGES.map((s) => [s, laneWorld(CLOUD_TERRACE.lanes[s], 12, 10)]),
) as Record<StageId, LaneWorld>;

const def: VignetteDef = {
  id: 't',
  rarity: 'common',
  stage: 'road',
  duration: 20,
  actors: [{ id: 'car', model: 'proc:duck' }],
  beats: [
    { at: 0, actor: 'car', set: { x: 0 } },
    { at: 0, actor: 'car', to: { x: 1 }, dur: 10 },
    { at: 4, actor: 'car', clip: { name: 'drive', speed: 2 } },
    { at: 5, actor: 'car', hide: ['roof'] },
    { at: 6, actor: 'car', show: ['roof'] },
    { at: 8, actor: 'car', loop: { bob: [0.5, 4], spin: 10 } },
  ],
};

const run = (t: number, mirror = false, over: Partial<VignetteDef> = {}): Run => ({
  serial: 1,
  def: { ...def, ...over },
  t,
  seed: 1234,
  mirror,
  suspended: 0,
});

describe('evaluating an actor', () => {
  const c = compile(def);
  it('sets, tweens and clamps', () => {
    const st = newActorState();
    evalActor(c, 0, 0, st);
    expect(st.x).toBe(0);
    evalActor(c, 0, 5, st);
    expect(st.x).toBeCloseTo(0.5);
    evalActor(c, 0, 10, st);
    expect(st.x).toBe(1);
    evalActor(c, 0, 99, st);
    expect(st.x).toBe(1);
  });

  it('eases', () => {
    const eased = compile({
      ...def,
      beats: [
        { at: 0, actor: 'car', set: { x: 0 } },
        { at: 0, actor: 'car', to: { x: 1 }, dur: 10, ease: 'in' },
      ],
    });
    const st = newActorState();
    evalActor(eased, 0, 5, st);
    expect(st.x).toBeCloseTo(0.25);
  });

  it('plays clips from the beat that starts them, and toggles nodes', () => {
    const st = newActorState();
    evalActor(c, 0, 3, st);
    expect(st.clip).toBeNull();
    evalActor(c, 0, 5.5, st);
    expect(st.clip).toBe('drive');
    expect(st.clipAt).toBe(4);
    expect(st.clipSpeed).toBe(2);
    expect(st.nodes.get('roof')).toBe(false);
    evalActor(c, 0, 7, st);
    expect(st.nodes.get('roof')).toBe(true);
  });

  it('adds loops on top (a bob, a spin) from when they start', () => {
    const st = newActorState();
    evalActor(c, 0, 9, st); // 1 s into the loop: sin(2pi/4) = 1
    expect(st.y).toBeCloseTo(0.5);
    expect(st.yaw).toBeCloseTo(10);
  });

  it('is a pure function of time (jumping around gives the same answers)', () => {
    const a: ActorState = newActorState();
    const b: ActorState = newActorState();
    evalActor(c, 0, 7.3, a);
    evalActor(c, 0, 2, b);
    evalActor(c, 0, 7.3, b);
    expect({ ...a, nodes: [...a.nodes] }).toEqual({ ...b, nodes: [...b.nodes] });
  });
});

describe('lane coordinates', () => {
  const lane = lanes.road;
  const out = { x: 0, y: 0, z: 0, heading: 0 };

  it('walks along the lane and offsets sideways and up', () => {
    lanePoint(lane, 0, 0, 0, false, out);
    expect([out.x, out.z]).toEqual([lane.ax, lane.az]);
    lanePoint(lane, 1, 0, 0, false, out);
    expect(out.x).toBeCloseTo(lane.bx);
    lanePoint(lane, 0.5, 0, 0.7, false, out);
    expect(out.y).toBeCloseTo(lane.y + 0.7);
    lanePoint(lane, 0.5, 1, 0, false, out);
    expect(Math.hypot(out.x - (lane.ax + lane.bx) / 2, out.z - lane.az)).toBeCloseTo(1);
  });

  it('offsets "along" in world units in the way the run travels, whichever way that is', () => {
    const base = { x: 0, y: 0, z: 0, heading: 0 };
    const moved = { x: 0, y: 0, z: 0, heading: 0 };
    for (const mirror of [false, true]) {
      lanePoint(lane, 0.4, 0, 0, mirror, base);
      lanePoint(lane, 0.4, 0, 0, mirror, moved, -2.5); // 2.5 units behind
      const away = Math.hypot(moved.x - base.x, moved.z - base.z);
      expect(away).toBeCloseTo(2.5);
      // behind = against the heading
      const h = (base.heading * Math.PI) / 180;
      const dot = (moved.x - base.x) * Math.sin(h) + (moved.z - base.z) * Math.cos(h);
      expect(dot, `mirror ${mirror}`).toBeCloseTo(-2.5);
      lanePoint(lane, 0.4, 0, 0, mirror, moved, 1.2);
      const ahead = (moved.x - base.x) * Math.sin(h) + (moved.z - base.z) * Math.cos(h);
      expect(ahead, `mirror ${mirror}`).toBeCloseTo(1.2);
    }
  });

  it('keeps "along" the same size in the picture whatever the lane length', () => {
    const short = { ...lane, ax: 0, bx: 10, length: 10, dx: 1, dz: 0, az: 0, bz: 0 };
    const long = { ...lane, ax: 0, bx: 40, length: 40, dx: 1, dz: 0, az: 0, bz: 0 };
    const a = { x: 0, y: 0, z: 0, heading: 0 };
    const b = { x: 0, y: 0, z: 0, heading: 0 };
    lanePoint(short, 0.5, 0, 0, false, a, -1);
    lanePoint(long, 0.5, 0, 0, false, b, -1);
    expect(a.x - 5).toBeCloseTo(-1);
    expect(b.x - 20).toBeCloseTo(-1);
  });

  it('evaluates along like any other property: set, tween, pure in time', () => {
    const alongDef: VignetteDef = {
      ...def,
      beats: [
        { at: 0, actor: 'car', set: { x: 0.5, along: -3 } },
        { at: 2, actor: 'car', to: { along: -1 }, dur: 4 },
      ],
    };
    const compiled = compile(alongDef);
    const st = newActorState();
    evalActor(compiled, 0, 1, st);
    expect(st.along).toBe(-3);
    evalActor(compiled, 0, 4, st);
    expect(st.along).toBeCloseTo(-2);
    evalActor(compiled, 0, 9, st);
    expect(st.along).toBe(-1);
    evalActor(compiled, 0, 0, st);
    expect(st.along).toBe(-3);
  });

  it('runs backwards when mirrored: the far end first, turned round', () => {
    lanePoint(lane, 0, 0, 0, true, out);
    expect(out.x).toBeCloseTo(lane.bx);
    const heading = out.heading;
    lanePoint(lane, 0, 0, 0, false, out);
    expect(Math.abs(heading - out.heading)).toBeCloseTo(180);
  });
});

describe('drawing a run', () => {
  const poses: { index: number; x: number; z: number; scale: number; stage: StageId }[] = [];
  const particles: { sprite: string; alpha: number }[] = [];
  const sink: PoseSink = {
    actor: (index, x, _y, z, _yaw, _pitch, _roll, scale, _state, stage) =>
      poses.push({ index, x, z, scale, stage }),
    particle: (sprite, _x, _y, _s, _r, alpha) => particles.push({ sprite, alpha }),
  };
  const ctx: DrawContext = {
    width: 1000,
    height: 800,
    lanes,
    project: (x, y, z, out) => {
      out.x = x * 10;
      out.y = z * 10 - y * 10;
    },
    k: 1,
    modelScale: 0.32,
    fade: 1,
  };

  it('poses each actor on its stage at the theme model scale', () => {
    poses.length = 0;
    drawRun(run(5), ctx, sink);
    expect(poses).toHaveLength(1);
    expect(poses[0]!.stage).toBe('road');
    expect(poses[0]!.scale).toBeCloseTo(0.32);
    expect(poses[0]!.x).toBeCloseTo(lanes.road.ax + (lanes.road.bx - lanes.road.ax) * 0.5);
  });

  it('puts an actor on another stage when it asks', () => {
    poses.length = 0;
    drawRun(
      run(5, false, { actors: [{ id: 'car', model: 'proc:duck', stage: 'path' }] }),
      ctx,
      sink,
    );
    expect(poses[0]!.stage).toBe('path');
  });

  it('emits particles from their own births: alive only between birth and death, the same every time', () => {
    const spawnDef: Partial<VignetteDef> = {
      beats: [
        {
          at: 2,
          spawn: {
            sprite: 'puff',
            n: 10,
            dur: 4,
            from: { actor: 'car' },
            life: [1, 2],
            speed: [5, 9],
            angle: [-100, -80],
          },
        },
      ],
    };
    const count = (t: number) => {
      particles.length = 0;
      drawRun(run(t, false, spawnDef), ctx, sink);
      return particles.length;
    };
    expect(count(1.9)).toBe(0);
    expect(count(3)).toBeGreaterThan(0);
    expect(count(30)).toBe(0);
    expect(count(3)).toBe(count(3));
    // every live particle fades in and out within [0, 1]
    particles.length = 0;
    drawRun(run(4, false, spawnDef), ctx, sink);
    for (const p of particles) expect(p.alpha).toBeGreaterThan(0);
  });

  it('fades at the ends and when suspended', () => {
    expect(runFade(0, 20, 0, 1.6)).toBe(0);
    expect(runFade(0.4, 20, 0, 1.6)).toBeCloseTo(0.5);
    expect(runFade(10, 20, 0, 1.6)).toBe(1);
    expect(runFade(19.4, 20, 0, 1.6)).toBeCloseTo(0.5);
    expect(runFade(10, 20, 0.8, 1.6)).toBeCloseTo(0.5);
    expect(runFade(10, 20, 2, 1.6)).toBe(0);
  });

  it('a fitted lane keeps a positive lat on its outer side, mirrored or not; an unfitted one mirrors it', () => {
    const lane = lanes.road;
    const out = { x: 0, y: 0, z: 0, heading: 0 };
    const fitted = { ...lane, latSign: -1 as const };
    const here = { x: 0, y: 0, z: 0, heading: 0 };
    lanePoint(fitted, 0.5, 1, 0, false, out);
    lanePoint(fitted, 0.5, 1, 0, true, here);
    expect(here.z).toBeCloseTo(out.z); // the same side: only the travel is mirrored
    expect(out.z).toBeCloseTo(lane.az - 0.6 * lane.dx);
    lanePoint(lane, 0.5, 1, 0, false, out);
    lanePoint(lane, 0.5, 1, 0, true, here);
    expect(here.z).toBeCloseTo(2 * lane.az - out.z); // an unfitted lane mirrors its sides
  });
});
