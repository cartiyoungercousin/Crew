import { describe, expect, it } from 'vitest';
import {
  MIN_GAP,
  gridPoints,
  leanPoints,
  pickQueueSpot,
  spotFree,
  type QueueRequest,
  type QueueSpot,
} from './queueSpots';

const spot = (
  key: string,
  kind: QueueSpot['kind'],
  x: number,
  z: number,
  extra = {},
): QueueSpot => ({
  key,
  kind,
  level: 0,
  x,
  z,
  yaw: 0,
  ...extra,
});

const request = (spots: QueueSpot[], over: Partial<QueueRequest> = {}): QueueRequest => ({
  spots,
  held: new Set(),
  occupied: [],
  fullStations: new Set(['pool']),
  from: { x: 0, z: 0, level: 0 },
  allowYard: true,
  ...over,
});

describe('queue spots', () => {
  const spots = [
    spot('y:0', 'yard', 1, 1),
    spot('s:4', 'sofa', 2, 2, { spotIndex: 4 }),
    spot('l:pool:0', 'lean', 5, 5, { stationUid: 'pool' }),
    spot('w:pool:0', 'watch', 8, 8, { stationUid: 'pool' }),
  ];

  it('prefers the watcher slot of a full station over a nearer lean spot, a sofa and the yard', () => {
    expect(pickQueueSpot(request(spots))?.key).toBe('w:pool:0');
  });

  it('falls back in order: lean, sofa, yard', () => {
    const held = new Set<string>(['w:pool:0']);
    expect(pickQueueSpot(request(spots, { held }))?.key).toBe('l:pool:0');
    held.add('l:pool:0');
    expect(pickQueueSpot(request(spots, { held }))?.key).toBe('s:4');
    held.add('s:4');
    expect(pickQueueSpot(request(spots, { held }))?.key).toBe('y:0');
    held.add('y:0');
    expect(pickQueueSpot(request(spots, { held }))).toBeNull();
  });

  it('only queues at a station that is full', () => {
    expect(pickQueueSpot(request(spots, { fullStations: new Set() }))?.key).toBe('s:4');
  });

  it('skips the yard when it is not allowed (night)', () => {
    expect(pickQueueSpot(request([spot('y:0', 'yard', 1, 1)], { allowYard: false }))).toBeNull();
  });

  it('never picks a spot somebody holds or stands within the gap of', () => {
    const near = [{ x: 8 + MIN_GAP - 0.05, z: 8, level: 0 }];
    expect(spotFree(spots[3] as QueueSpot, request(spots, { occupied: near }))).toBe(false);
    const far = [{ x: 8 + MIN_GAP + 0.05, z: 8, level: 0 }];
    expect(spotFree(spots[3] as QueueSpot, request(spots, { occupied: far }))).toBe(true);
    // another floor does not count
    expect(
      spotFree(spots[3] as QueueSpot, request(spots, { occupied: [{ x: 8, z: 8, level: 1 }] })),
    ).toBe(true);
  });

  it('takes the nearest of its kind, then the key, and is deterministic', () => {
    const two = [
      spot('w:pool:1', 'watch', 6, 0, { stationUid: 'pool' }),
      spot('w:pool:0', 'watch', 3, 0, { stationUid: 'pool' }),
    ];
    expect(pickQueueSpot(request(two))?.key).toBe('w:pool:0');
    expect(pickQueueSpot(request(two))).toEqual(pickQueueSpot(request(two)));
    const tied = [spot('b', 'yard', 1, 0), spot('a', 'yard', -1, 0)];
    expect(pickQueueSpot(request(tied))?.key).toBe('a');
  });

  it('a crowd picks distinct spots, none closer than the gap', () => {
    const grid = gridPoints({ minX: 0, maxX: 12, minZ: 0, maxZ: 12 }, 1.5, 1).map((p, i) =>
      spot(`y:${i}`, 'yard', p.x, p.z),
    );
    const held = new Set<string>();
    const placed: QueueSpot[] = [];
    for (let i = 0; i < 20; i++) {
      const pick = pickQueueSpot(
        request(grid, {
          held,
          occupied: placed.map((p) => ({ x: p.x, z: p.z, level: p.level })),
        }),
      );
      expect(pick).not.toBeNull();
      if (!pick) break;
      held.add(pick.key);
      placed.push(pick);
    }
    expect(new Set(placed.map((p) => p.key)).size).toBe(placed.length);
    for (let i = 0; i < placed.length; i++)
      for (let j = i + 1; j < placed.length; j++)
        expect(
          Math.hypot(
            (placed[i] as QueueSpot).x - (placed[j] as QueueSpot).x,
            (placed[i] as QueueSpot).z - (placed[j] as QueueSpot).z,
          ),
        ).toBeGreaterThanOrEqual(MIN_GAP);
  });
});

describe('lean points and grids', () => {
  it('six distinct points on a ring around the item, each facing it', () => {
    const item = { x: 10, z: 20, w: 2.4, d: 1.3, yaw: 0 };
    const pts = leanPoints(item);
    expect(pts).toHaveLength(6);
    const keys = new Set(pts.map((p) => `${p.x.toFixed(2)},${p.z.toFixed(2)}`));
    expect(keys.size).toBe(6);
    const radius = Math.hypot(2.4, 1.3) / 2 + 0.95;
    for (const p of pts) {
      expect(Math.hypot(p.x - 10, p.z - 20)).toBeCloseTo(radius, 5);
      // facing the item: the forward vector points at the centre
      expect(Math.sin(p.yaw) * (10 - p.x) + Math.cos(p.yaw) * (20 - p.z)).toBeGreaterThan(
        radius - 0.01,
      );
    }
    // the first is on the item's front side (+z at yaw 0)
    expect((pts[0] as { z: number }).z).toBeGreaterThan(20);
  });

  it('a grid stays inside the margin and covers the rectangle', () => {
    const pts = gridPoints({ minX: 2, maxX: 38, minZ: 18, maxZ: 46 }, 2, 1.5);
    expect(pts.length).toBeGreaterThan(100);
    for (const p of pts) {
      expect(p.x).toBeGreaterThanOrEqual(3.5);
      expect(p.x).toBeLessThanOrEqual(36.5);
      expect(p.z).toBeGreaterThanOrEqual(19.5);
      expect(p.z).toBeLessThanOrEqual(44.5);
    }
  });
});
