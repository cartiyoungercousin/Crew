// No two surfaces of a house fight for one plane (they flicker as the camera moves)

import { describe, expect, it, vi } from 'vitest';
import {
  BoxGeometry,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type BufferGeometry,
} from 'three';
import shipped from '../../../../assets/catalog/catalog.json';
import type { CatalogItem } from '@shared/home/catalog';
import { TIER_IDS, roomsOf } from '@shared/home/blueprint';
import { loadBlueprints } from '@shared/home/blueprints';
import { FLOOR_HEIGHT } from '@shared/house/moduleTable';
import { coplanarClashes, selfOverlap, type Piece } from './coplanar.testutil';
import { kitTris } from './kitTris.testutil';
import { LIFT, layerRank, liftParts } from './layerLift';
import { TERRAIN_Y, keysOfSet } from './moduleIndex';
import { buildPlan } from './plan';

vi.setConfig({ testTimeout: 180_000 });

const byId = new Map((shipped.items as unknown as CatalogItem[]).map((i) => [i.id, i]));
const bps = loadBlueprints();
const UP = new Vector3(0, 1, 0);
const SLIVER = 0.04;

describe('no two surfaces in one plane', () => {
  for (const tier of TIER_IDS)
    it(tier, async () => {
      const bp = bps[tier];
      const plan = buildPlan({
        blueprint: bp,
        layout: {
          schema: 2,
          tier,
          expansions: [],
          revision: 0,
          rooms: roomsOf(bp).map((r) => ({
            roomId: r.id,
            floorMat: null,
            wallMat: null,
            items: [],
          })),
        },
        catalog: (id) => byId.get(id),
      });
      const pieces: Piece[] = [];
      for (const m of plan.modules) {
        // (the plain wall that stands in a cut-down window's place is never drawn with the window
        if (!m.key || m.when === 'cutOnly' || m.dress === 'mask') continue;
        const kit = await kitTris(m.key, [], true);
        expect(kit, m.key).not.toBeNull();
        pieces.push({
          name: m.key,
          v: kit!.v,
          mats: kit!.mats,
          matrix: new Matrix4().compose(
            new Vector3(m.x, m.y, m.z),
            new Quaternion().setFromAxisAngle(UP, (m.yaw * Math.PI) / 180),
            m.scale ? new Vector3(m.scale.x, m.scale.y, m.scale.z) : new Vector3(1, 1, 1),
          ),
        });
      }
      for (const c of plan.connectors) {
        const kit = c.key ? await kitTris(c.key, c.hidden ?? []) : null;
        if (!c.key || !kit) continue;
        const lift = c.connector.kind === 'elevator';
        for (let l = 0; l < (lift ? c.connector.levels.length : 1); l++)
          pieces.push({
            name: c.key,
            v: kit.v,
            mats: kit.mats,
            matrix: new Matrix4()
              .makeRotationY(((c.connector.yaw ?? 0) * Math.PI) / 180)
              .setPosition(c.x, c.y + l * FLOOR_HEIGHT, c.z),
          });
      }
      const clashes = coplanarClashes(pieces).filter(
        // (nobody sees the underside of a doorstep that lies in the ground)
        (c) => c.area > SLIVER && !(c.face === '-y' && c.at.y < TERRAIN_Y && c.at.y > -1),
      );
      expect(
        clashes.map(
          (c) =>
            `${c.a} and ${c.b} share a ${c.face} plane over ${c.area.toFixed(2)} m2, at ${c.at.x.toFixed(2)}, ${c.at.y.toFixed(2)}, ${c.at.z.toFixed(2)}`,
        ),
      ).toEqual([]);
    });
});

describe('the boards of one piece', () => {
  const SETS = ['cottage', 'house', 'villa', 'tower', 'skyscraper', 'interior'];
  const openings = SETS.flatMap(keysOfSet).filter((k) => /\/(d[12]00|w\d+|f\d+)$/.test(k));
  it('a casing or a window frame never crosses itself in one plane', async () => {
    expect(openings.length).toBeGreaterThan(25);
    const bad: string[] = [];
    for (const key of openings) {
      const area = selfOverlap((await kitTris(key))!.v);
      if (area > 0.001) bad.push(`${key}: ${(area * 1e4).toFixed(0)} cm2`);
    }
    expect(bad).toEqual([]);
  });
});

describe('standing pieces out by their rank', () => {
  const box = (): { geometry: BoxGeometry; matrix: Matrix4 } => ({
    geometry: new BoxGeometry(2, 1, 0.4),
    matrix: new Matrix4().makeTranslation(0, 0.5, 0),
  });
  const r = (v: number): number => Math.round(v * 1e5) / 1e5;
  const bounds = (parts: { geometry: BoxGeometry; matrix: Matrix4 }[]): number[] => {
    const g = parts[0]!.geometry.clone().applyMatrix4(parts[0]!.matrix);
    g.computeBoundingBox();
    const b = g.boundingBox!;
    return [b.min.x, b.max.x, b.min.y, b.max.y, b.min.z, b.max.z].map(r);
  };

  it('a wall stays as it is, a ledge grows by its rank but not at its ends, a corner only sideways', () => {
    expect(layerRank('cottage/wall2')).toBe(0);
    const wall = box();
    expect(liftParts('cottage/wall2', [wall])[0]!.geometry).toBe(wall.geometry);
    const d = layerRank('tower/ledge200') * LIFT;
    expect(d).toBeGreaterThan(0);
    expect(bounds(liftParts('tower/ledge200', [box()]))).toEqual([
      -1,
      1,
      r(-d),
      r(1 + d),
      r(-0.2 - d),
      r(0.2 + d),
    ]);
    const c = layerRank('cottage/cornerOuter') * LIFT;
    expect(bounds(liftParts('cottage/cornerOuter', [box()]))).toEqual([
      r(-1 - c),
      r(1 + c),
      0,
      1,
      r(-0.2 - c),
      r(0.2 + c),
    ]);
  });

  it('a pane of glass in front of its board stays in front of it: both faces of a sheet move', () => {
    const board = box();
    const pane = (back: boolean): { geometry: PlaneGeometry; matrix: Matrix4 } => ({
      geometry: new PlaneGeometry(0.5, 0.5),
      matrix: new Matrix4().compose(
        new Vector3(0, 0.5, 0.203),
        new Quaternion().setFromAxisAngle(UP, back ? Math.PI : 0),
        new Vector3(1, 1, 1),
      ),
    });
    const [b, front, back] = liftParts('villa/entrySurround', [board, pane(false), pane(true)]);
    const zOf = (p: { geometry: BufferGeometry; matrix: Matrix4 }): number => {
      const g = p.geometry.clone().applyMatrix4(p.matrix);
      g.computeBoundingBox();
      return r(g.boundingBox!.max.z);
    };
    const d = layerRank('villa/entrySurround') * LIFT;
    expect(d).toBeGreaterThan(0.003);
    expect(zOf(b!)).toBe(r(0.2 + d));
    expect(zOf(front!)).toBe(r(0.203 + d));
    expect(zOf(back!)).toBe(r(0.203 - d));
  });

  it('what lies over another piece outranks it, and nothing grows by more than a finger', () => {
    const over = (a: string, b: string): void =>
      expect(layerRank(a), `${a} over ${b}`).toBeGreaterThan(layerRank(b));
    over('tower/cornerOuter', 'tower/wall1');
    over('tower/ledge200', 'tower/cornerOuter');
    over('tower/ledgeCorner', 'tower/ledge200');
    over('tower/cornice200', 'tower/pilaster');
    over('house/doorSurround', 'house/plinth050');
    over('pool/basinEdge', 'pool/deck050');
    over('skyscraper/roofTree', 'skyscraper/roofDeck200');
    over('villa/cladW200', 'villa/w200');
    for (const k of ['tower/corniceCorner', 'tower/planter200', 'skyscraper/terraceCorner'])
      expect(layerRank(k) * LIFT).toBeLessThan(0.015);
  });
});
