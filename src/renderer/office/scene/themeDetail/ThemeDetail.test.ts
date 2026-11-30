// @vitest-environment node
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Mesh, MeshToonMaterial, type BufferGeometry } from 'three';
import { ALL_THEMES } from '@shared/roomStyle/themes';
import { layoutOffice } from '../deskLayout';
import { WALL_HEIGHT } from '../layout';
import { toonMaterial } from '../style/toon';
import { ThemeDetail, detailLevelFor, type ThemeTargets } from './ThemeDetail';
import { surfacesFor } from './surfaceStyles';
import { disposeSurfaceTextures, surfaceCacheStats } from './surfaceTextures';
import { paintWall } from './wallSurfaces';

// the chalkboard menu is drawn on a canvas; with no canvas it is left out (everything else is built
// the same)
beforeAll(() => {
  (globalThis as { document?: unknown }).document = {
    createElement: () => ({ getContext: () => null }),
  };
});

const targets = (): ThemeTargets => ({
  wallA: toonMaterial('#FFFFFF', { unique: true }),
  wallB: toonMaterial('#FFFFFF', { unique: true }),
  floorTop: toonMaterial('#FFFFFF', { unique: true }),
  wainscot: toonMaterial('#FFFFFF', { unique: true }),
});

const meshesOf = (d: ThemeDetail): Mesh[] => {
  const out: Mesh[] = [];
  d.group.traverse((o) => {
    if ((o as Mesh).isMesh) out.push(o as Mesh);
  });
  return out;
};
const triangles = (m: Mesh): number => {
  const g = m.geometry as BufferGeometry;
  return (g.index ? g.index.count : g.getAttribute('position').count) / 3;
};

afterEach(() => disposeSurfaceTextures());

describe('ThemeDetail', () => {
  const layout = layoutOffice(6);

  for (const theme of ALL_THEMES) {
    it(`${theme.id}: a handful of merged draws, a sane number of triangles, and the room's own materials repainted`, () => {
      const t = targets();
      const d = new ThemeDetail(layout, t);
      const painted = d.setTheme(theme);
      const meshes = meshesOf(d);
      // the whole shell is a few draws
      expect(meshes.length).toBeGreaterThanOrEqual(2);
      expect(meshes.length).toBeLessThanOrEqual(14);
      const tris = meshes.reduce((n, m) => n + triangles(m), 0);
      expect(tris).toBeLessThan(60_000);
      expect(d.partCount).toBeGreaterThan(8);
      expect(d.partCount).toBeLessThan(1500);
      const s = surfacesFor(theme);
      expect(painted.floor).toBe(s.floor !== 'kit' && s.floor !== 'boards');
      expect(painted.wallA).toBe(s.wallA !== 'canvas');
      expect(painted.wallB).toBe(s.wallB !== 'canvas');
      // a drawn wall carries its tile, repeated along the wall's own length
      if (painted.wallB && s.wallB !== 'canvas') {
        const map = t.wallB.map!;
        const tile = paintWall(s.wallB, `${theme.id}|b`);
        expect(map.repeat.x * tile.tileW).toBeCloseTo(layout.width, 5);
        expect(map.repeat.y * tile.tileH).toBeCloseTo(WALL_HEIGHT, 5);
      }
      // the kit's panelling tiles show only where the theme has none of its own
      expect(t.wainscot.visible).toBe(s.panelling === null);
      for (const m of meshes) {
        // static, and no light and no shadow caster was added
        expect(m.matrixAutoUpdate).toBe(false);
        expect(m.castShadow).toBe(false);
      }
      d.dispose();
    });
  }

  it('shows its tiers by detail level: structure always, dressing from 1, the fine things from 2', () => {
    const d = new ThemeDetail(layout, targets());
    d.setTheme(ALL_THEMES.find((x) => x.id === 'garden')!);
    const [structure, dressing, fine] = d.group.children;
    d.setDetail(2);
    expect([structure!.visible, dressing!.visible, fine!.visible]).toEqual([true, true, true]);
    d.setDetail(1);
    expect([structure!.visible, dressing!.visible, fine!.visible]).toEqual([true, true, false]);
    d.setDetail(0);
    expect([structure!.visible, dressing!.visible, fine!.visible]).toEqual([true, false, false]);
    // and what is in each tier: the frames and the skirting are structure; the ivy and the pots are
    // fine
    expect(structure!.children.length).toBeGreaterThan(0);
    expect(fine!.children.length).toBeGreaterThan(0);
    d.dispose();
  });

  it('maps the light detail of the quality ladder to the tiers', () => {
    expect([3, 2, 1, 0].map(detailLevelFor)).toEqual([2, 2, 1, 0]);
  });

  it('keeps the detail level it was given when the theme changes', () => {
    const d = new ThemeDetail(layout, targets());
    d.setDetail(0);
    d.setTheme(ALL_THEMES.find((x) => x.id === 'loft')!);
    expect(d.group.children[1]!.visible).toBe(false);
    d.setTheme(ALL_THEMES.find((x) => x.id === 'library')!);
    expect(d.group.children[1]!.visible).toBe(false);
    d.dispose();
  });

  it('gives back every texture it took when the theme changes and when it is disposed, and keeps the glass shades lit by the lamps', () => {
    const t = targets();
    const d = new ThemeDetail(layout, t);
    d.setTheme(ALL_THEMES.find((x) => x.id === 'library')!);
    const inUse = surfaceCacheStats().inUse;
    expect(inUse).toBeGreaterThanOrEqual(4);
    d.setTheme(ALL_THEMES.find((x) => x.id === 'modern')!);
    // the library's four were given back, the Modern theme took its own: the count in use does not
    // grow
    expect(surfaceCacheStats().inUse).toBeLessThanOrEqual(inUse);
    // glass shades (the library's opal globes) glow with the lamps: an emissive toon material
    d.setTheme(ALL_THEMES.find((x) => x.id === 'penthouse')!);
    d.setLamp(1);
    const lit = meshesOf(d)
      .map((m) => m.material as MeshToonMaterial)
      .filter((m) => m.emissive && m.emissiveIntensity > 0.5);
    expect(lit.length).toBeGreaterThan(0);
    d.setLamp(0);
    const glass = meshesOf(d)
      .map((m) => m.material as MeshToonMaterial)
      .filter((m) => m.emissive && m.emissive.getHex() !== 0);
    expect(glass.length).toBeGreaterThan(0);
    expect(glass.every((m) => m.emissiveIntensity === 0)).toBe(true);
    d.dispose();
    expect(surfaceCacheStats().inUse).toBe(0);
  });

  it('puts the same theme on a rebuilt room without drawing a texture twice', () => {
    const a = new ThemeDetail(layout, targets());
    a.setTheme(ALL_THEMES.find((x) => x.id === 'coffee')!);
    const cached = surfaceCacheStats().cached;
    const b = new ThemeDetail(layout, targets());
    b.setTheme(ALL_THEMES.find((x) => x.id === 'coffee')!);
    expect(surfaceCacheStats().cached).toBe(cached);
    a.dispose();
    b.dispose();
  });

  it('has hung lights for themes that hang them, with a pool of light under each', () => {
    const d = new ThemeDetail(layout, targets());
    d.setTheme(ALL_THEMES.find((x) => x.id === 'coffee')!);
    expect(d.glows.length).toBeGreaterThan(2);
    for (const g of d.glows) {
      expect(g.strength).toBeGreaterThan(0);
      expect(g.rx).toBeGreaterThan(0.5);
    }
    d.setTheme(ALL_THEMES.find((x) => x.id === 'starter')!);
    expect(d.glows).toHaveLength(0);
    d.dispose();
  });
});
