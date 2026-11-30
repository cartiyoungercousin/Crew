import { OrthographicCamera, Vector3 } from 'three';
import { layoutOffice } from '../deskLayout';
import { CAMERA_DIRECTION, homeFrameFor, homeZoom } from '../homeView';
import { WALL_HEIGHT } from '../layout';
import { planShell, roomOutline, shellFactsOf } from '../themeDetail/plan';
import { themeOf, type ThemeId } from '@shared/roomStyle/themes';
import { fitLanes, type FitRoom, type FitView, type PlacedLane, type Vec2 } from './laneFit';
import { CLOUD_TERRACE, STAGES, type LaneWorld, type StageId } from './theme';
import type { ZoneLayout } from './zones';

export const TOOLBAR = 64;

export interface HomeFixture {
  view: FitView;
  room: FitRoom;
  placed: Record<StageId, PlacedLane>;
  lanes: Record<StageId, LaneWorld>;
  layout: ZoneLayout;
}

export function homeFixture(
  agents: number,
  width: number,
  height: number,
  theme: ThemeId = 'starter',
): HomeFixture {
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
  const view: FitView = { width, height, top: TOOLBAR, project };
  const room: FitRoom = {
    width: layout.width,
    depth: layout.depth,
    wallHeight: WALL_HEIGHT,
    plinthMargin: CLOUD_TERRACE.plinth.margin,
    plinthBottom: CLOUD_TERRACE.plinth.top - CLOUD_TERRACE.plinth.thickness,
    outline: roomOutline(layout, planShell(themeOf(theme), shellFactsOf(layout))),
  };
  const placed = fitLanes(view, room, CLOUD_TERRACE.lanes);
  const lanes = {} as Record<StageId, LaneWorld>;
  for (const stage of STAGES) lanes[stage] = placed[stage].world;
  return {
    view,
    room,
    placed,
    lanes,
    layout: { lanes, project, rect: { x0: 0, y0: TOOLBAR, x1: width, y1: height } },
  };
}

// The window sizes and agent counts the lane tests sweep.
export const SIZES: readonly [number, number][] = [
  [1280, 800],
  [1440, 900],
  [1920, 1080],
];
export const AGENT_COUNTS: readonly number[] = [1, 2, 3, 4, 6, 8];
