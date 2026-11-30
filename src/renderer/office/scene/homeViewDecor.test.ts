import { describe, expect, it } from 'vitest';
import { layoutOffice } from './deskLayout';
import { HOME_ZOOM_MIN, floorFrameFor, homeFrameFor, homeRegion, homeZoom } from './homeView';

describe('the home view of a room that grew and was dressed', () => {
  const layout = layoutOffice(4, { grow: { x: 3, z: 3 } });

  it('is the same view as before when nothing is dressed (the desks and a margin)', () => {
    const plain = layoutOffice(4);
    expect(homeRegion(layout)).toEqual(homeRegion(plain));
    const a = homeFrameFor(layout);
    const b = homeFrameFor(plain);
    expect([a.halfW, a.halfH]).toEqual([b.halfW, b.halfH]);
    expect(a.target.toArray()).toEqual(b.target.toArray());
  });

  it('takes in the dressed floor too, so the new floor is in the picture', () => {
    const far = { minX: 12, maxX: 13.5, minZ: 8, maxZ: 11 };
    const region = homeRegion(layout, far);
    expect(region.maxX).toBeGreaterThanOrEqual(far.maxX);
    expect(region.maxZ).toBeGreaterThanOrEqual(far.maxZ);
    const plain = homeFrameFor(layout);
    const wide = homeFrameFor(layout, far);
    expect(wide.halfW).toBeGreaterThan(plain.halfW);
    expect(wide.halfH).toBeGreaterThan(plain.halfH);
    // and the camera zooms out to fit it (never past the home zoom limit)
    const z0 = homeZoom(plain, 13.4, 9.4);
    const z1 = homeZoom(wide, 13.4, 9.4);
    expect(z1).toBeLessThan(z0);
    expect(z1).toBeGreaterThanOrEqual(HOME_ZOOM_MIN);
  });

  it('never frames beyond the floor the room has', () => {
    const region = homeRegion(layout, { minX: -5, maxX: 99, minZ: -5, maxZ: 99 });
    expect(region.minZ).toBeGreaterThanOrEqual(0);
    expect(region.maxZ).toBeLessThanOrEqual(layout.depth);
  });

  it('frames the whole floor for the level-up reveal, wider than the home view', () => {
    const floor = floorFrameFor(layout);
    const home = homeFrameFor(layout);
    expect(floor.halfW).toBeGreaterThan(home.halfW);
    expect(floor.halfH).toBeGreaterThan(home.halfH);
    expect(floor.target.x).toBeCloseTo(layout.width / 2);
    expect(floor.target.z).toBeCloseTo(layout.depth / 2);
    // a bigger floor is a bigger frame
    const bigger = floorFrameFor(layoutOffice(4, { grow: { x: 5, z: 5 } }));
    expect(bigger.halfW).toBeGreaterThan(floor.halfW);
  });
});
