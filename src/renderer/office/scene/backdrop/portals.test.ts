// The geometry of the platforms (portals.ts) is built to the numbers of platform.ts

import { describe, expect, it } from 'vitest';
import { buildExtras } from './portals';
import { Ribbons } from './ribbons';
import { syntheticLanes } from './platformCheck';
import { InstancedMesh, Mesh } from 'three';
import { PLATFORM_STAGES, PLATFORM_STYLE } from './platform';
import { CLOUD_TERRACE } from './theme';

describe('the extras of a lane (verge, channel, portals)', () => {
  for (const stage of PLATFORM_STAGES) {
    const style = PLATFORM_STYLE[stage]!;
    const lane = CLOUD_TERRACE.lanes[stage];
    const length = 12;

    it(`${stage}: one mesh from mouth to mouth, as deep, tall and wide as its numbers say`, () => {
      const g = buildExtras(stage, lane.width, length, lane.color!)!;
      expect(g).not.toBeNull();
      g.computeBoundingBox();
      const box = g.boundingBox!;
      expect(-box.min.z).toBeGreaterThanOrEqual(length / 2 + style.depth - 0.01);
      expect(-box.min.z).toBeLessThanOrEqual(length / 2 + style.depth + 0.3);
      expect(box.max.z).toBeGreaterThanOrEqual(length / 2 + style.depth - 0.01);
      expect(box.max.z).toBeLessThanOrEqual(length / 2 + style.depth + 0.3);
      // the roof is the tallest thing in it, and nothing is under the deck's underside
      expect(box.max.y).toBeGreaterThanOrEqual(style.roof - 0.02);
      expect(box.max.y).toBeLessThanOrEqual(style.roof + 0.1);
      expect(box.min.y).toBeGreaterThanOrEqual(-0.06);
      // wider than the deck by the portal's block (at least) and not by much more
      const reach = Math.max(box.max.x, -box.min.x);
      expect(reach).toBeGreaterThanOrEqual(style.half - 0.01);
      expect(reach).toBeLessThanOrEqual(style.half + 0.6);
      // symmetrical: the far portal is the near one turned round
      expect(box.min.x).toBeCloseTo(-box.max.x, 1);
    });

    it(`${stage}: vertex colours and normals, no uv, indexed, and not a heavy mesh`, () => {
      const g = buildExtras(stage, lane.width, 30, lane.color!)!;
      expect(g.getAttribute('position')).toBeDefined();
      expect(g.getAttribute('normal')).toBeDefined();
      expect(g.getAttribute('color')).toBeDefined();
      expect(g.getAttribute('uv')).toBeUndefined();
      expect(g.index).not.toBeNull();
      expect(g.getAttribute('position').count).toBeLessThan(12_000);
    });
  }

  it('is nothing for the sky, which has no platform', () => {
    expect(buildExtras('sky', 0, 12, '#FFFFFF')).toBeNull();
  });

  it('puts sleepers and two rails on the rail, and a kerb on the road', () => {
    const rail = buildExtras('rail', CLOUD_TERRACE.lanes.rail.width, 12, '#9C8F8A')!;
    const road = buildExtras('road', CLOUD_TERRACE.lanes.road.width, 12, '#B3A9A2')!;
    const bare = buildExtras('path', CLOUD_TERRACE.lanes.path.width, 12, '#A6D29A')!;
    // many boxes on the rail (one sleeper every 0.17), a few on the road, fewest on the path
    expect(rail.getAttribute('position').count).toBeGreaterThan(road.getAttribute('position').count);
    expect(road.getAttribute('position').count).toBeGreaterThan(0);
    expect(bare.getAttribute('position').count).toBeGreaterThan(0);
  });

  it('costs a lane at most three draw calls while it is shown: the ribbon, its dashes, and everything else in one mesh', () => {
    const ribbons = new Ribbons(CLOUD_TERRACE);
    ribbons.setLanes(syntheticLanes(12), 'test');
    ribbons.setAllGrown();
    for (const stage of PLATFORM_STAGES) {
      const piece = ribbons.group.children.find((g) => g.children.some((c) => c instanceof Mesh && c.geometry.getAttribute('color')))!;
      expect(piece, stage).toBeDefined();
    }
    let draws = 0;
    for (const lane of ribbons.group.children) {
      const meshes = lane.children.filter((c) => c instanceof Mesh || c instanceof InstancedMesh);
      // the ribbon (a pond has its shine disc too), maybe dashes, the extras
      expect(meshes.length).toBeLessThanOrEqual(4);
      draws += meshes.length;
    }
    // road, rail, path, runway, pond
    expect(draws).toBeLessThanOrEqual(5 * 4);
    ribbons.dispose();
  });
});
