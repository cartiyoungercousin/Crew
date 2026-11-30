// Graphics 'off' hides the house's shadows without switching the shadow map off

import { Scene, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { HouseLighting } from './HouseLighting';

function fakeRenderer() {
  const shadowMap = { enabled: false, type: 0, autoUpdate: true, needsUpdate: false };
  return { shadowMap } as unknown as WebGLRenderer & { shadowMap: typeof shadowMap };
}

describe('the house lights at each graphics quality', () => {
  it('off keeps the shadow map and the caster (no program changes) but fades the shadow out and never redraws it', () => {
    const lighting = new HouseLighting(new Scene());
    const renderer = fakeRenderer();
    lighting.setQuality('high', renderer);
    lighting.update(0.016, 1000, renderer);
    expect(renderer.shadowMap.needsUpdate).toBe(true);
    expect(lighting.key.shadow.intensity).toBe(1);

    renderer.shadowMap.needsUpdate = false;
    lighting.setQuality('off', renderer);
    expect(renderer.shadowMap.enabled).toBe(true);
    expect(lighting.key.castShadow).toBe(true);
    expect(lighting.key.shadow.intensity).toBe(0);
    // dirty, and long past the refresh period: still no redraw while off
    lighting.invalidateShadows();
    lighting.update(0.016, 60_000, renderer);
    expect(renderer.shadowMap.needsUpdate).toBe(false);

    lighting.setQuality('low', renderer);
    expect(lighting.key.shadow.intensity).toBe(1);
    lighting.update(0.016, 61_000, renderer);
    expect(renderer.shadowMap.needsUpdate).toBe(true);
  });

  it('off leaves the map at its size (nothing to gain from a new one); low and high size it', () => {
    const lighting = new HouseLighting(new Scene());
    const renderer = fakeRenderer();
    lighting.setQuality('high', renderer);
    expect(lighting.key.shadow.mapSize.x).toBe(2048);
    lighting.setQuality('off', renderer);
    expect(lighting.key.shadow.mapSize.x).toBe(2048);
    lighting.setQuality('low', renderer);
    expect(lighting.key.shadow.mapSize.x).toBe(1024);
  });
});
