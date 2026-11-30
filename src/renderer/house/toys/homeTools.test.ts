import { describe, expect, it } from 'vitest';
import {
  BIG_BUBBLE_TAP_S,
  CHARGE_FULL_S,
  POWER_MIN,
  THROW_MAX,
  THROW_MIN,
  TOOLS,
  blockedReason,
  catchBall,
  chargeLevel,
  chargePower,
  cycleFilter,
  cycleTool,
  holsterTool,
  initialTools,
  press,
  pressTool,
  reconcileTools,
  release,
  throwSpeed,
  tickTools,
  togglePhotoMode,
  zoomBy,
  ZOOM_MAX,
  type ToolState,
} from './toolBelt';
import {
  DAMP_MS,
  GROW_EVERY_MS,
  MAX_STAGE,
  THIRSTY_AFTER_MS,
  parseCareBook,
  plantLook,
  plantStatus,
  thirst,
  water,
} from './plantCare';
import { BALL_RADIUS, predictArc, stepBall, tossBall, type BallRay } from './ballPhysics';
import { MAX_BUBBLES, blowBubble, stepBubble, wobble } from './bubbles';
import { TOYS } from './toyState';

const WALK = { walking: true };
const MAP = { walking: false };
const at = (s: ToolState, now: number): ToolState => tickTools(s, now);

describe('the home tools', () => {
  it('are a camera, a bubble wand and a ball on keys 1 to 3; the street toys keep 4 and 5', () => {
    expect(TOOLS.map((t) => [t.key, t.id])).toEqual([
      ['1', 'camera'],
      ['2', 'bubbles'],
      ['3', 'ball'],
    ]);
    const keys = [...TOOLS.map((t) => t.key), ...TOYS.map((t) => t.key)];
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('come out on their key or the wheel while walking, go away on the same key, on Q, or when a panel opens', () => {
    const s = pressTool(initialTools(), '2', WALK);
    expect(s.equipped).toBe('bubbles');
    expect(pressTool(initialTools(), '2', MAP).equipped).toBeNull();
    expect(pressTool(s, '2', WALK).equipped).toBeNull();
    expect(holsterTool(s).equipped).toBeNull();
    const empty = initialTools();
    expect(holsterTool(empty)).toBe(empty);
    expect(reconcileTools(s, MAP).equipped).toBeNull();
    expect(reconcileTools(s, WALK)).toBe(s);
    expect(cycleTool(s, 1, WALK).equipped).toBe('ball');
    expect(cycleTool(cycleTool(s, 1, WALK), 1, WALK).equipped).toBe('camera');
    expect(cycleTool(s, -1, WALK).equipped).toBe('camera');
    expect(cycleTool(empty, 1, WALK).equipped).toBe('camera');
    expect(cycleTool(s, 1, MAP)).toBe(s);
  });

  it('the camera shoots on the press, then waits its cooldown', () => {
    const s = pressTool(initialTools(), '1', WALK);
    const shot = press(s, WALK);
    expect(shot.action).toBe('shoot');
    expect(blockedReason(shot.state, WALK)).toBe('busy');
    expect(press(shot.state, WALK).action).toBeNull();
    expect(press(at(shot.state, 5), WALK).action).toBe('shoot');
    expect(release(shot.state, WALK).action).toBeNull();
    expect(press(s, MAP).action).toBeNull();
  });

  it('the camera zooms with the wheel, changes its look on R, has a photo mode on X, and all of it resets when put away (the look stays)', () => {
    let s = pressTool(initialTools(), '1', WALK);
    for (let i = 0; i < 20; i++) s = zoomBy(s, 1);
    expect(s.zoom).toBe(ZOOM_MAX);
    s = zoomBy(s, -1);
    expect(s.zoom).toBeCloseTo(ZOOM_MAX - 0.25, 6);
    s = cycleFilter(s);
    expect(s.filter).toBe('warm');
    s = cycleFilter(cycleFilter(cycleFilter(s)));
    expect(s.filter).toBe('none');
    s = cycleFilter(togglePhotoMode(s));
    expect(s.photoMode).toBe(true);
    const away = holsterTool(s);
    expect(away.zoom).toBe(1);
    expect(away.photoMode).toBe(false);
    expect(away.filter).toBe('warm');
    // none of it touches the other tools
    const wand = pressTool(initialTools(), '2', WALK);
    expect(zoomBy(wand, 1)).toBe(wand);
    expect(cycleFilter(wand)).toBe(wand);
    expect(togglePhotoMode(wand)).toBe(wand);
  });

  it('the wand blows while held; a quick click is one big bubble', () => {
    let s = pressTool(initialTools(), '2', WALK);
    const down = press(s, WALK);
    expect(down.action).toBe('blow');
    s = down.state;
    expect(s.blowFrom).toBe(0);
    const tap = release(at(s, BIG_BUBBLE_TAP_S / 2), WALK);
    expect(tap.action).toEqual({ kind: 'big_bubble' });
    expect(tap.state.blowFrom).toBeNull();
    const held = release(at(s, 2), WALK);
    expect(held.action).toBeNull();
    expect(held.state.blowFrom).toBeNull();
    // a panel opening mid-blow stops it
    expect(reconcileTools(s, MAP).blowFrom).toBeNull();
  });

  it('the ball winds up while held, flies on release (harder the longer), and while it is out a press calls it back', () => {
    let s = pressTool(initialTools(), '3', WALK);
    const down = press(s, WALK);
    expect(down.action).toBe('charge');
    s = down.state;
    expect(chargeLevel(at(s, 0))).toBe(0);
    expect(chargeLevel(at(s, CHARGE_FULL_S / 2))).toBeGreaterThan(0.5);
    expect(chargeLevel(at(s, CHARGE_FULL_S * 3))).toBe(1);
    const light = release(at(s, 0.05), WALK);
    const hard = release(at(s, CHARGE_FULL_S), WALK);
    expect(light.action?.kind).toBe('throw');
    const lp = light.action?.kind === 'throw' ? light.action.power : 0;
    const hp = hard.action?.kind === 'throw' ? hard.action.power : 0;
    expect(lp).toBeGreaterThanOrEqual(POWER_MIN);
    expect(hp).toBe(1);
    expect(lp).toBeLessThan(hp);
    s = hard.state;
    expect(s.ballOut).toBe(true);
    expect(s.chargeFrom).toBeNull();
    // while it is out, a press is the call-back, never a second ball
    const back = press(at(s, 5), WALK);
    expect(back.action).toBe('recall');
    expect(release(back.state, WALK).action).toBeNull();
    s = catchBall(back.state);
    expect(s.ballOut).toBe(false);
    expect(press(at(s, 10), WALK).action).toBe('charge');
  });

  it('a wind-up let go after a panel opened throws nothing', () => {
    const s = press(pressTool(initialTools(), '3', WALK), WALK).state;
    expect(release(at(s, 1), MAP).action).toBeNull();
    expect(reconcileTools(s, MAP).chargeFrom).toBeNull();
  });

  it('the throw speed spans a gentle lob to a hard throw', () => {
    expect(throwSpeed(0)).toBe(THROW_MIN);
    expect(throwSpeed(1)).toBe(THROW_MAX);
    expect(throwSpeed(2)).toBe(THROW_MAX);
    expect(chargePower(0)).toBe(POWER_MIN);
    expect(chargePower(CHARGE_FULL_S)).toBe(1);
  });
});

describe('plant care', () => {
  const t0 = 1_700_000_000_000;

  it('the first watering grows a step, a second one while damp does nothing', () => {
    const a = water(undefined, t0);
    expect(a.kind).toBe('watered');
    if (a.kind !== 'watered') return;
    expect(a.grew).toBe(true);
    expect(a.care.stage).toBe(1);
    expect(water(a.care, t0 + DAMP_MS / 2).kind).toBe('damp');
  });

  it('grows at most one step a day, up to the top stage', () => {
    let care = water(undefined, t0).care;
    // later the same day: watered, not grown
    const sameDay = water(care, t0 + DAMP_MS + 1);
    expect(sameDay.kind === 'watered' && !sameDay.grew).toBe(true);
    for (let d = 1; d < 10; d++) care = water(care, t0 + d * GROW_EVERY_MS).care;
    expect(care.stage).toBe(MAX_STAGE);
    expect(plantStatus(care, care.lastWatered + DAMP_MS + 1)).toBe('Thriving');
  });

  it('keeps the growth it earned and never droops now that the can is gone; a new plant is fine', () => {
    const care = water(undefined, t0).care;
    expect(thirst(undefined, t0)).toBe(0);
    expect(thirst(care, t0 + 1000)).toBe(0);
    expect(thirst(care, t0 + DAMP_MS + THIRSTY_AFTER_MS * 10)).toBe(1);
    const dry = plantLook(care, t0 + DAMP_MS + THIRSTY_AFTER_MS * 10);
    expect(dry.droop).toBe(1);
    expect(dry.pale).toBe(0);
    expect(dry.grow).toBeGreaterThan(1);
    expect(plantStatus(care, t0 + DAMP_MS + THIRSTY_AFTER_MS)).toBe('Thirsty');
    expect(plantStatus(undefined, t0)).toBe('Never watered');
  });

  it('parses a stored book strictly', () => {
    const good = { waters: 3, stage: 9, lastWatered: t0, lastGrowth: t0 };
    const book = parseCareBook(
      JSON.stringify({ 'uid-1': good, 'bad uid!': good, 'uid-2': { waters: 'x' }, 'uid-3': null }),
    );
    expect(Object.keys(book)).toEqual(['uid-1']);
    expect(book['uid-1']?.stage).toBe(MAX_STAGE);
    expect(parseCareBook('nope')).toEqual({});
    expect(parseCareBook('[1,2]')).toEqual({});
  });
});

describe('the ball', () => {
  // a 4 x 4 m room with a floor at y = 0, walls at x = 0 / 4 and z = 0 / 4
  const room: BallRay = (ox, oy, oz, dx, dy, dz, far) => {
    let best: { t: number; nx: number; ny: number; nz: number } | null = null;
    const planes: [number, number, number, number][] = [
      [0, 1, 0, 0],
      [1, 0, 0, 0],
      [-1, 0, 0, -4],
      [0, 0, 1, 0],
      [0, 0, -1, -4],
    ];
    for (const [nx, ny, nz, d] of planes) {
      const denom = nx * dx + ny * dy + nz * dz;
      if (denom >= 0) continue;
      const t = -(nx * ox + ny * oy + nz * oz - d) / denom;
      if (t >= 0 && t <= far && (!best || t < best.t)) best = { t, nx, ny, nz };
    }
    return best;
  };

  it('bounces off the walls, stays in the room and comes to rest on the floor', () => {
    const b = tossBall({ x: 2, y: 1.4, z: 2 }, { x: 1, y: 0, z: 0.3 });
    let bounces = 0;
    for (let t = 0; t < 12 && !b.resting; t += 1 / 60) bounces += stepBall(b, 1 / 60, room).length;
    expect(b.resting).toBe(true);
    expect(bounces).toBeGreaterThan(1);
    expect(b.y).toBeGreaterThan(BALL_RADIUS - 0.01);
    expect(b.y).toBeLessThan(BALL_RADIUS + 0.03);
    expect(b.x).toBeGreaterThan(0);
    expect(b.x).toBeLessThan(4);
    expect(b.z).toBeGreaterThan(0);
    expect(b.z).toBeLessThan(4);
  });

  it('never tunnels through a wall, even at a long frame', () => {
    const b = tossBall({ x: 3.5, y: 1, z: 2 }, { x: 1, y: 0, z: 0 }, 40);
    for (let i = 0; i < 30; i++) {
      stepBall(b, 0.1, room);
      expect(b.x).toBeLessThan(4);
    }
  });

  it('the aim arc lands where the throw first lands, and a harder throw goes further', () => {
    const from = { x: 0.5, y: 1.4, z: 2 };
    const dir = { x: 1, y: 0.05, z: 0 };
    const soft = predictArc(from, dir, throwSpeed(0.25), room, 2, 0.05, 0.12);
    expect(soft.points.length).toBeGreaterThan(3);
    expect(soft.landed).not.toBeNull();
    // the real throw, stepped the same way, meets the floor at the same spot
    const b = tossBall(from, dir, throwSpeed(0.25), 0.12);
    let first: { x: number; y: number } | null = null;
    for (let t = 0; t < 3 && !first; t += 1 / 120) {
      if (stepBall(b, 1 / 120, room).length > 0) first = { x: b.x, y: b.y };
    }
    expect(first).not.toBeNull();
    expect(Math.abs((soft.landed?.x ?? 0) - (first?.x ?? 9))).toBeLessThan(0.1);
    const hard = predictArc(from, dir, throwSpeed(1), room, 2, 0.05, 0.12);
    // the hard one reaches the far wall (x = 4) before the floor
    expect((hard.landed?.x ?? 0) > (soft.landed?.x ?? 0)).toBe(true);
  });
});

describe('the bubbles', () => {
  const open: BallRay = () => null;
  const floor: BallRay = (ox, oy, oz, dx, dy, dz, far) => {
    if (dy >= 0) return null;
    const t = -oy / dy;
    return t <= far ? { t, nx: 0, ny: 1, nz: 0 } : null;
  };
  let seed = 3;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  it('leave the wand forward, slow down, sink gently and pop when their time is up', () => {
    const b = blowBubble({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 0, z: -1 }, rand);
    expect(b.vz).toBeLessThan(0);
    let popped = false;
    for (let t = 0; t < 20 && !popped; t += 1 / 60) popped = stepBubble(b, 1 / 60, open) === 'pop';
    expect(popped).toBe(true);
    expect(b.age).toBeGreaterThanOrEqual(b.life - 1e-9);
    expect(b.z).toBeLessThan(-0.5);
    expect(b.z).toBeGreaterThan(-4);
    expect(Math.hypot(b.vx, b.vz)).toBeLessThan(0.5);
  });

  it('pop on the floor, and a big one is bigger and lives longer', () => {
    const b = blowBubble({ x: 0, y: 0.3, z: 0 }, { x: 0, y: -1, z: 0 }, rand);
    let result: string | null = null;
    for (let i = 0; i < 300 && !result; i++) result = stepBubble(b, 1 / 60, floor);
    expect(result).toBe('pop');
    expect(b.y).toBeGreaterThanOrEqual(-1e-6);
    const big = blowBubble({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 }, rand, true);
    expect(big.r).toBeGreaterThan(0.15);
    expect(big.life).toBeGreaterThan(8);
    expect(MAX_BUBBLES).toBeGreaterThanOrEqual(20);
    const [sx, sy] = wobble(big);
    expect(Math.abs(sx - 1)).toBeLessThan(0.2);
    expect(Math.abs(sy - 1)).toBeLessThan(0.2);
  });
});
