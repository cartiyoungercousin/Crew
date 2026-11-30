import { describe, expect, it } from 'vitest';
import {
  TOOLS,
  blockedReason,
  catchBall,
  holsterTool,
  initialTools,
  pressTool,
  reconcileTools,
  tickTools,
  spendTool,
  zoomBy,
  ZOOM_MAX,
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
import { MAX_PHOTOS, addPhoto, parseAlbum, photoCaption, removePhoto, type Photo } from './album';
import { BALL_RADIUS, stepBall, tossBall, type BallRay } from './ballPhysics';
import { TOYS } from './toyState';

const WALK = { walking: true };
const MAP = { walking: false };

describe('the home tools', () => {
  it('are a camera, a watering can and a ball on keys 1 to 3; the street toys keep 4 and 5', () => {
    expect(TOOLS.map((t) => [t.key, t.id])).toEqual([
      ['1', 'camera'],
      ['2', 'can'],
      ['3', 'ball'],
    ]);
    const keys = [...TOOLS.map((t) => t.key), ...TOYS.map((t) => t.key)];
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('come out on their key while walking, go away on the same key, on Q, or when a panel opens', () => {
    const s = pressTool(initialTools(), '2', WALK);
    expect(s.equipped).toBe('can');
    expect(pressTool(initialTools(), '2', MAP).equipped).toBeNull();
    expect(pressTool(s, '2', WALK).equipped).toBeNull();
    expect(holsterTool(s).equipped).toBeNull();
    const empty = initialTools();
    expect(holsterTool(empty)).toBe(empty);
    expect(reconcileTools(s, MAP).equipped).toBeNull();
    expect(reconcileTools(s, WALK)).toBe(s);
  });

  it('have a cooldown, and there is one ball: once tossed it must be picked up first', () => {
    let s = pressTool(initialTools(), '3', WALK);
    expect(blockedReason(s, WALK)).toBeNull();
    s = spendTool(s, WALK);
    expect(s.ballOut).toBe(true);
    expect(blockedReason(s, WALK)).toBe('busy');
    s = tickTools(s, 10);
    expect(blockedReason(s, WALK)).toBe('ball_out');
    expect(spendTool(s, WALK)).toBe(s);
    s = catchBall(s);
    expect(blockedReason(s, WALK)).toBeNull();
  });

  it('the camera zooms with the wheel between 1x and 2.5x and resets when put away', () => {
    let s = pressTool(initialTools(), '1', WALK);
    for (let i = 0; i < 20; i++) s = zoomBy(s, 1);
    expect(s.zoom).toBe(ZOOM_MAX);
    s = zoomBy(s, -1);
    expect(s.zoom).toBeCloseTo(ZOOM_MAX - 0.25, 6);
    expect(holsterTool(s).zoom).toBe(1);
    // the wheel does nothing to other tools
    const can = pressTool(initialTools(), '2', WALK);
    expect(zoomBy(can, 1)).toBe(can);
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

  it('droops when left dry, is never worse than fully thirsty, and a new plant is fine', () => {
    const care = water(undefined, t0).care;
    expect(thirst(undefined, t0)).toBe(0);
    expect(thirst(care, t0 + 1000)).toBe(0);
    expect(thirst(care, t0 + DAMP_MS + THIRSTY_AFTER_MS * 10)).toBe(1);
    const dry = plantLook(care, t0 + DAMP_MS + THIRSTY_AFTER_MS);
    expect(dry.droop).toBeLessThan(1);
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

describe('the photo album', () => {
  const photo = (i: number): Photo => ({
    id: `p${i}`,
    at: 1000 + i,
    url: 'data:image/jpeg;base64,AAAA',
    place: 'Den',
  });

  it('keeps the newest first and at most twelve', () => {
    let album: Photo[] = [];
    for (let i = 0; i < 20; i++) album = addPhoto(album, photo(i));
    expect(album).toHaveLength(MAX_PHOTOS);
    expect(album[0]?.id).toBe('p19');
    expect(removePhoto(album, 'p19')[0]?.id).toBe('p18');
  });

  it('refuses anything that is not a small JPEG data URL, stored or new', () => {
    const bad = { ...photo(1), url: 'https://example.com/x.jpg' };
    expect(addPhoto([], bad)).toEqual([]);
    const huge = { ...photo(2), url: 'data:image/jpeg;base64,' + 'A'.repeat(200_000) };
    expect(addPhoto([], huge)).toEqual([]);
    const parsed = parseAlbum(JSON.stringify([photo(1), bad, photo(1), { id: 3 }, photo(5)]));
    expect(parsed.map((p) => p.id)).toEqual(['p5', 'p1']);
    expect(parseAlbum('{}')).toEqual([]);
    expect(photoCaption({ at: new Date(2026, 11, 2, 14, 5).getTime(), place: 'Den' })).toBe(
      'Den · 2 Dec, 14:05',
    );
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
});
