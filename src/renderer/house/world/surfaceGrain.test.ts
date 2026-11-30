import { describe, expect, it } from 'vitest';
import { MeshToonMaterial, ShaderChunk } from 'three';
import { GRAIN, GRAIN_FRAGMENT_PARS, grainForName, grainOf, withGrain } from './surfaceGrain';
import { warmChunk } from './warmRamp';

describe('surface grain', () => {
  it('reads the kind from the kit material name, the furniture upholstery and an explicit kind', () => {
    expect(grainForName('lawnDark')).toBe(GRAIN.lawn);
    expect(grainForName('floorA')).toBe(GRAIN.plank);
    expect(grainForName('roofB')).toBe(GRAIN.shingle);
    expect(grainForName('brickC')).toBe(GRAIN.masonry);
    expect(grainForName('asphalt')).toBe(GRAIN.asphalt);
    expect(grainForName('carpet_rose')).toBe(GRAIN.fabric);
    // trims, paint, glass and metal stay crisp
    for (const n of ['trim', 'glass', 'steel', 'picket', 'white', 'brass', 'door'])
      expect(grainForName(n), n).toBe(0);
    const m = new MeshToonMaterial();
    m.name = 'wood';
    expect(grainOf(m)).toBe(GRAIN.timber);
    expect(grainOf(withGrain(m, 'soil'))).toBe(GRAIN.soil);
  });

  it('rides in the warm ramp chunk as a uniform: one program for every kind', () => {
    const chunk = warmChunk() + GRAIN_FRAGMENT_PARS(-0.3);
    expect(chunk).toContain('crewGrain');
    expect(chunk).toContain('getGradientIrradiance');
    expect(warmChunk()).not.toEqual(ShaderChunk.gradientmap_pars_fragment);
    expect(chunk).toContain('uniform float uGrain');
    expect(chunk).not.toMatch(/#define\s+GRAIN/);
  });
});
