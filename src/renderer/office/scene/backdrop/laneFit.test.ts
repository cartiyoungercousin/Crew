import { OrthographicCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { WALL_HEIGHT } from '../layout';
import { layoutOffice } from '../deskLayout';
import { CAMERA_DIRECTION, homeFrameFor, homeZoom } from '../homeView';
import { chordOf, fitLanes, silhouette, type FitRoom, type FitView, type Vec2 } from './laneFit';
import { CLOUD_TERRACE } from './theme';

// The camera exactly as OfficeScene builds it (frustum from the window's shape, home target and
// zoom).
function homeView(agents: number, width: number, height: number): { view: FitView; room: FitRoom } {
  const layout = layoutOffice(agents);
  const frame = homeFrameFor(layout);
  const aspect = width / height;
  const viewH = Math.max(9.4, 13.4 / aspect);
  const viewW = viewH * aspect;
  const cam = new OrthographicCamera(-viewW / 2, viewW / 2, viewH / 2, -viewH / 2, 0.1, 200);
  cam.zoom = homeZoom(frame, viewW, viewH);
  cam.position.copy(frame.target).addScaledVector(CAMERA_DIRECTION, 40);
  cam.lookAt(frame.target);
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld(true);
  const v = new Vector3();
  const project = (x: number, y: number, z: number): Vec2 => {
    v.set(x, y, z).project(cam);
    return { x: (v.x * 0.5 + 0.5) * width, y: (-v.y * 0.5 + 0.5) * height };
  };
  return {
    view: { width, height, top: 64, project },
    room: {
      width: layout.width,
      depth: layout.depth,
      wallHeight: WALL_HEIGHT,
      plinthMargin: CLOUD_TERRACE.plinth.margin,
      plinthBottom: CLOUD_TERRACE.plinth.top - CLOUD_TERRACE.plinth.thickness,
    },
  };
}

function inside(poly: Vec2[], p: Vec2): boolean {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const c = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (c === 0) continue;
    if (sign === 0) sign = Math.sign(c);
    else if (Math.sign(c) !== sign) return false;
  }
  return true;
}

const SIZES: [number, number][] = [
  [1280, 800],
  [1920, 1080],
];

describe('fitLanes: every lane is visible in a margin of the home view', () => {
  for (const [w, h] of SIZES) {
    for (let n = 1; n <= 8; n++) {
      it(`${n} agent${n > 1 ? 's' : ''} at ${w}x${h}`, () => {
        const { view, room } = homeView(n, w, h);
        const placed = fitLanes(view, room, CLOUD_TERRACE.lanes);
        const sil = silhouette(view, room);
        for (const [stage, lane] of Object.entries(placed)) {
          // visible: a decent length of the lane's centre line is inside the window (below the
          // toolbar)
          expect(lane.chord, `${stage} chord at ${n}`).toBeGreaterThan(Math.min(w, h) * 0.15);
          // behind the room, never over it: samples along the visible chord are outside the
          // silhouette
          const y = CLOUD_TERRACE.lanes[stage as keyof typeof CLOUD_TERRACE.lanes].y;
          const a = view.project(lane.world.ax, y, lane.world.az);
          const b = view.project(lane.world.bx, y, lane.world.bz);
          const u = {
            x: (b.x - a.x) / Math.hypot(b.x - a.x, b.y - a.y),
            y: (b.y - a.y) / Math.hypot(b.x - a.x, b.y - a.y),
          };
          const { mid } = chordOf(view, a, u);
          for (const t of [-0.3, 0, 0.3]) {
            const p = { x: mid.x + u.x * lane.chord * t, y: mid.y + u.y * lane.chord * t };
            expect(inside(sil, p), `${stage} ${t} at ${p.x | 0},${p.y | 0}`).toBe(false);
          }
        }
      });
    }
  }
});

describe('fitLanes: a positive lat means "on the outer side of the lane" wherever the lane lies', () => {
  it('flips for lanes behind the back-right wall or beside the front-right edge, not for the others', () => {
    for (let n = 1; n <= 8; n++) {
      const { view, room } = homeView(n, 1280, 800);
      for (const lane of Object.values(fitLanes(view, room, CLOUD_TERRACE.lanes))) {
        const expected = lane.side === 'far' || lane.side === 'right' ? -1 : 1;
        expect(lane.world.latSign, `${lane.stage} (${lane.side}) at ${n}`).toBe(expected);
      }
    }
  });
});

describe('fitLanes: reserved rectangles', () => {
  it('changes nothing when nothing is reserved', () => {
    const { view, room } = homeView(4, 1920, 1080);
    const plain = fitLanes(view, room, CLOUD_TERRACE.lanes);
    const none = fitLanes(view, room, CLOUD_TERRACE.lanes, undefined, []);
    expect(none).toEqual(plain);
  });

  it('moves a lane that would run through a reserved corner to another side where it has a run there', () => {
    // the top right corner of a window with four desks: the lanes behind the back-right wall run
    // through it
    const { view, room } = homeView(4, 1920, 1080);
    const corner = { x0: 1500, y0: 78, x1: 1910, y1: 420 };
    const plain = fitLanes(view, room, CLOUD_TERRACE.lanes);
    const kept = fitLanes(view, room, CLOUD_TERRACE.lanes, undefined, [corner]);
    // it is a plan, not a wall: every lane is still placed and still visible
    for (const lane of Object.values(kept)) expect(lane.chord).toBeGreaterThan(150);
    // a lane that was running through the corner now keeps a side that does not
    let moved = 0;
    for (const stage of Object.keys(plain) as (keyof typeof plain)[])
      if (plain[stage].side !== kept[stage].side) moved++;
    expect(moved).toBeGreaterThan(0);
  });
});
