import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  BuildCamera,
  MAX_VIEW_HEIGHT,
  MIN_VIEW_HEIGHT,
  clampHeight,
  fitHeight,
  insetCentre,
  panDelta,
} from './BuildCamera';

const floor = { minX: 12, maxX: 28, minZ: 6, maxZ: 22 };

function camera(aspect = 1.6): BuildCamera {
  const c = new BuildCamera();
  c.setAspect(aspect);
  c.frame(floor, true);
  return c;
}

/** Where a floor point lands on screen (normalised, up positive) through the real three.js camera */
function toNdc(c: BuildCamera, x: number, y: number, z: number): { x: number; y: number } {
  const v = new Vector3(x, y, z).project(c.camera);
  return { x: v.x, y: v.y };
}

describe('framing', () => {
  it('fits a wide floor by its width and a deep floor by its depth', () => {
    expect(fitHeight({ minX: 0, maxX: 40, minZ: 0, maxZ: 10 }, 2, 0)).toBe(20);
    expect(fitHeight({ minX: 0, maxX: 10, minZ: 0, maxZ: 40 }, 2, 0)).toBe(40);
    expect(fitHeight({ minX: 0, maxX: 2, minZ: 0, maxZ: 2 }, 1.6, 0)).toBe(6); // never closer than the minimum
    expect(fitHeight(floor, 1.6, 1.5)).toBeGreaterThan(fitHeight(floor, 1.6, 0));
  });

  it('centres the floor and puts all of it in the picture', () => {
    const c = camera();
    expect(c.center).toEqual({ x: 20, z: 14 });
    for (const [x, z] of [
      [floor.minX, floor.minZ],
      [floor.maxX, floor.minZ],
      [floor.minX, floor.maxZ],
      [floor.maxX, floor.maxZ],
    ] as const) {
      const p = toNdc(c, x, 0, z);
      expect(Math.abs(p.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(1);
    }
  });
});

describe('looking straight down with the street at the bottom', () => {
  it('+z is up the picture and +x is to the left', () => {
    const c = camera();
    const centre = toNdc(c, 20, 0, 14);
    expect(centre.x).toBeCloseTo(0, 5);
    expect(centre.y).toBeCloseTo(0, 5);
    expect(toNdc(c, 20, 0, 18).y).toBeGreaterThan(0.01); // deeper into the lot: up
    expect(toNdc(c, 20, 0, 10).y).toBeLessThan(-0.01);
    expect(toNdc(c, 24, 0, 14).x).toBeLessThan(-0.01); // +x: left
    expect(toNdc(c, 16, 0, 14).x).toBeGreaterThan(0.01);
  });

  it('unproject is the inverse of the real projection, at any zoom and pan', () => {
    const c = camera();
    c.zoom(0.7, 0.3, -0.2);
    c.panPixels(40, -25, 800);
    c.snap();
    for (const [nx, ny] of [
      [0, 0],
      [0.5, 0.5],
      [-0.8, 0.2],
      [0.9, -0.9],
    ] as const) {
      const p = c.unproject(nx, ny, 0);
      const back = toNdc(c, p.x, p.y, p.z);
      expect(back.x).toBeCloseTo(nx, 4);
      expect(back.y).toBeCloseTo(ny, 4);
    }
  });
});

describe('the tilted 3D view', () => {
  it('looks down from the street side and unproject is still the inverse of the projection', () => {
    const c = camera();
    c.setTilt(true, true);
    expect(c.tilted).toBe(true);
    expect(c.camera.position.z).toBeLessThan(14);
    expect(c.camera.position.y).toBeGreaterThan(0);
    for (const [nx, ny] of [
      [0, 0],
      [0.5, 0.5],
      [-0.8, 0.2],
      [0.9, -0.9],
    ] as const) {
      const p = c.unproject(nx, ny, 0);
      const back = toNdc(c, p.x, p.y, p.z);
      expect(back.x).toBeCloseTo(nx, 4);
      expect(back.y).toBeCloseTo(ny, 4);
    }
    // on a plane a level up too
    c.setPlane(3.2);
    c.snap();
    const p = c.unproject(0.3, -0.4, 3.2);
    const back = toNdc(c, p.x, p.y, p.z);
    expect(back.x).toBeCloseTo(0.3, 4);
    expect(back.y).toBeCloseTo(-0.4, 4);
  });

  it('keeps the whole floor in the picture and zooms at the cursor', () => {
    const c = camera();
    c.setTilt(true, true);
    for (const [x, z] of [
      [floor.minX, floor.minZ],
      [floor.maxX, floor.maxZ],
    ] as const) {
      const p = toNdc(c, x, 0, z);
      expect(Math.abs(p.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(1);
    }
    const under = c.unproject(0.5, 0.3, 0);
    c.zoom(0.6, 0.5, 0.3);
    c.snap();
    const after = toNdc(c, under.x, 0, under.z);
    expect(after.x).toBeCloseTo(0.5, 4);
    expect(after.y).toBeCloseTo(0.3, 4);
    c.setTilt(false, true);
    expect(c.tilted).toBe(false);
  });
});

describe('panels over the window and limits per floor', () => {
  it('frames the floor in the part of the window the panels leave free', () => {
    const c = new BuildCamera();
    c.setAspect(1.6);
    // a drawer of 320 px on the right of a 1600 x 1000 canvas, a 150 px tray at the bottom
    c.setInsets({ left: 0, right: 320, top: 0, bottom: 150 }, 1600, 1000);
    c.frame(floor, true);
    const free = insetCentre({ left: 0, right: 320, top: 0, bottom: 150 }, 1600, 1000);
    const mid = toNdc(c, (floor.minX + floor.maxX) / 2, 0, (floor.minZ + floor.maxZ) / 2);
    expect(mid.x).toBeCloseTo(free.x, 4);
    expect(mid.y).toBeCloseTo(free.y, 4);
    // and every corner stays clear of the drawer (screen x below the drawer's left edge)
    const drawerEdge = 1 - (2 * 320) / 1600;
    for (const [x, z] of [
      [floor.minX, floor.minZ],
      [floor.maxX, floor.maxZ],
      [floor.minX, floor.maxZ],
    ] as const)
      expect(toNdc(c, x, 0, z).x).toBeLessThan(drawerEdge + 1e-6);
  });

  it('zooms and pans only within the floor being built', () => {
    const c = camera();
    c.setZoomRange(4, 30);
    for (let i = 0; i < 40; i++) c.zoom(2);
    expect(c.height).toBe(30);
    for (let i = 0; i < 40; i++) c.zoom(0.5);
    expect(c.height).toBe(4);
    c.setBounds({ minX: 10, maxX: 30, minZ: 4, maxZ: 24 });
    c.panPixels(1e6, 1e6, 800);
    expect(c.center.x).toBe(30);
    expect(c.center.z).toBe(24);
  });

  it('the tilted pan moves further along the depth (it is foreshortened)', () => {
    expect(panDelta(0, 100, 20, 800, 0.5).z).toBeCloseTo(5, 6);
    expect(panDelta(0, 100, 20, 800).z).toBeCloseTo(2.5, 6);
  });
});

describe('panning and zooming', () => {
  it('dragging the picture moves the camera the other way', () => {
    const c = camera();
    const before = c.center;
    const d = panDelta(100, 0, 20, 800);
    expect(d).toEqual({ x: 2.5, z: 0 });
    c.panPixels(100, 0, 800);
    c.snap();
    // the floor point that was under the middle is now to the right of it, as dragging to the right
    // would show
    const p = toNdc(c, before.x, 0, before.z);
    expect(p.x).toBeGreaterThan(0);
  });

  it('zooming keeps the point under the cursor where it is', () => {
    const c = camera();
    const nx = 0.6;
    const ny = -0.4;
    const under = c.unproject(nx, ny, 0);
    c.zoom(0.5, nx, ny);
    c.snap();
    const after = toNdc(c, under.x, 0, under.z);
    expect(after.x).toBeCloseTo(nx, 4);
    expect(after.y).toBeCloseTo(ny, 4);
    expect(c.height).toBeLessThan(fitHeight(floor, 1.6));
  });

  it('is limited: no closer than 3 m tall, no further than 90, and the target stays on the lot', () => {
    const c = camera();
    for (let i = 0; i < 40; i++) c.zoom(0.5);
    expect(c.height).toBe(MIN_VIEW_HEIGHT);
    for (let i = 0; i < 40; i++) c.zoom(2);
    expect(c.height).toBe(MAX_VIEW_HEIGHT);
    expect(clampHeight(-4)).toBe(MIN_VIEW_HEIGHT);
    c.setBounds({ minX: 0, maxX: 40, minZ: 0, maxZ: 48 });
    c.panPixels(1e6, 1e6, 800);
    expect(c.center.x).toBeLessThanOrEqual(40);
    expect(c.center.z).toBeLessThanOrEqual(48);
    c.panPixels(-1e8, -1e8, 800);
    expect(c.center.x).toBeGreaterThanOrEqual(0);
    expect(c.center.z).toBeGreaterThanOrEqual(0);
  });

  it('eases to a new frame unless reduced motion is on', () => {
    const c = camera();
    c.frame({ minX: 0, maxX: 6, minZ: 0, maxZ: 6 });
    c.update(0.016);
    expect(c.currentHeight).toBeGreaterThan(c.height); // still on its way
    for (let i = 0; i < 200; i++) c.update(0.016);
    expect(c.currentHeight).toBeCloseTo(c.height, 3);
    const r = new BuildCamera();
    r.reducedMotion = true;
    r.setAspect(1.6);
    r.frame(floor);
    r.update(0.016);
    expect(r.currentHeight).toBe(r.height);
  });

  it('keys pan with the zoom, and the floor plane can be a level up', () => {
    const c = camera();
    const start = c.center;
    c.panKeys(0, 1, 0.5); // up the picture = +z
    expect(c.center.z).toBeGreaterThan(start.z);
    c.panKeys(1, 0, 0.5); // right = -x
    expect(c.center.x).toBeLessThan(start.x);
    c.setPlane(3.2);
    c.snap();
    expect(c.camera.position.y).toBeGreaterThan(3.2);
  });
});
