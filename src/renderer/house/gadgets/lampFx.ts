// How a bought lamp looks and answers (Crew House)

import {
  AdditiveBlending,
  Box3,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Sprite,
  SpriteMaterial,
  type BufferGeometry,
  type Material,
  type Matrix4,
  type Texture,
} from 'three';
import { darkness } from '../lighting/HouseLighting';
import { GLOW_GAIN, glowLevel } from '../world/ModuleLibrary';
import { makePoolTexture } from '../world/poolFalloff';
import {
  DEFAULT_MOUNT_Y,
  lampIsOn,
  lampSpot,
  lampSwitch,
  setLampSwitch,
  type LampKind,
} from './catalogLamps';
import type { Behavior, GadgetEnv } from './behaviors';

let soft: Texture | null = null;
function softTexture(): Texture {
  return (soft ??= makePoolTexture());
}

export interface LampSpec {
  uid: string;
  itemId: string;
  kind: LampKind;
  w: number;
  d: number;
  height: number;
  /** A wall lamp's mount height above its floor */
  mountY: number | null;
}

// A lamp's shade (or bulb)
export interface ShadePart {
  geometry: BufferGeometry;
  matrix: Matrix4;
  material: Material;
}

export interface LampBehavior extends Behavior {
  /** Whether it is on now (the switch, else the dark) */
  on(): boolean;
  light: { x: number; y: number; z: number };
}

const POOL_RADIUS: Record<LampKind, number> = { floor: 1.15, table: 0.5, wall: 0.9, post: 1.7 };
const HALO: Record<LampKind, number> = { floor: 0.7, table: 0.5, wall: 0.55, post: 1.0 };

/** An unlit shade: the lamp's own colour dimmed toward a grey cream */
const SHADE_OFF = new Color('#9C927F');

export function lampBehavior(
  s: LampSpec,
  env: GadgetEnv,
  shade: readonly ShadePart[] = [],
): LampBehavior {
  const group = new Group();
  const shades = shade.map((p) => {
    const material = p.material.clone() as MeshBasicMaterial;
    // (both faces: a cone shade seen from the front shows its lit inside, not just two edges)
    material.side = DoubleSide;
    const base = material.color.clone();
    const mesh = new Mesh(p.geometry, material);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(p.matrix);
    mesh.userData.noAO = true;
    group.add(mesh);
    return { material, base };
  });
  // where the shade is (item frame): the glow and the light follow it
  const bounds = new Box3();
  for (const p of shade) {
    p.geometry.computeBoundingBox();
    if (p.geometry.boundingBox) bounds.union(p.geometry.boundingBox.clone().applyMatrix4(p.matrix));
  }
  const spot = lampSpot(s.kind, s.height, s.itemId, bounds.isEmpty() ? null : bounds);
  const lx = spot.x;
  const lz = spot.z;
  const ly = spot.light;
  const floorY = s.kind === 'wall' ? -(s.mountY ?? DEFAULT_MOUNT_Y) : 0;
  const warm = '#FFD59A';
  const haloMat = new SpriteMaterial({
    map: softTexture(),
    color: warm,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
  });
  const halo = new Sprite(haloMat);
  halo.scale.setScalar(HALO[s.kind]);
  halo.position.set(lx, spot.halo, lz);
  halo.renderOrder = 5;
  halo.visible = false;
  group.add(halo);
  const r = POOL_RADIUS[s.kind];
  const poolMat = new MeshBasicMaterial({
    color: warm,
    alphaMap: softTexture(),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
    side: DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const pool = new Mesh(new PlaneGeometry(r * 2, r * 2), poolMat);
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(lx, floorY + 0.014, lz + (s.kind === 'wall' ? 0.45 : 0));
  pool.renderOrder = 4;
  pool.userData.noAO = true;
  pool.visible = false;
  group.add(pool);

  let night = env.night();
  let k = lampIsOn(lampSwitch(s.uid), night) ? 1 : 0;
  const on = (): boolean => lampIsOn(lampSwitch(s.uid), night);
  const top = s.kind === 'wall' ? 0.4 : Math.max(0.5, s.height);
  return {
    group,
    aim: {
      x: 0,
      z: 0,
      hx: Math.max(0.18, s.w / 2),
      hz: Math.max(0.18, s.d / 2),
      y0: s.kind === 'wall' ? -0.15 : 0,
      y1: top,
    },
    light: { x: lx, y: ly, z: lz },
    on,
    label: () => (on() ? 'Turn the lamp off' : 'Turn the lamp on'),
    use() {
      setLampSwitch(s.uid, !on());
      env.sfx.play('click', 0.7);
      return null;
    },
    update(dt, f) {
      night = f.night;
      k += ((on() ? 1 : 0) - k) * Math.min(1, dt * 6);
      const dark = darkness(f.night);
      const visible = k > 0.01;
      halo.visible = visible;
      pool.visible = visible;
      for (const p of shades)
        p.material.color
          .copy(SHADE_OFF)
          .multiply(p.base)
          .lerp(p.base, k)
          .multiplyScalar(1 + GLOW_GAIN * glowLevel(f.night) * k);
      haloMat.opacity = k * (0.3 + 0.5 * dark);
      poolMat.opacity = k * (0.25 + 0.5 * dark) * (s.kind === 'wall' ? 0.7 : 1);
    },
    state: () => ({ on: on(), k: Math.round(k * 100) / 100 }),
    dispose() {
      haloMat.dispose();
      poolMat.dispose();
      for (const p of shades) p.material.dispose();
      pool.geometry.dispose();
      group.removeFromParent();
    },
  };
}
