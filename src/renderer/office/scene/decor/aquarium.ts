// The aquarium (room level 8): the one shop item built in code, because the house catalog has no
// fish tank

import { ConeGeometry, Group, Mesh, MeshBasicMaterial, SphereGeometry } from 'three';
import { toonMaterial } from '../style/toon';
import { box } from '../furniture';

export interface Aquarium {
  group: Group;
  // Move the fish (seconds on the scene clock).
  swim: (t: number) => void;
}

const TANK_W = 0.9;
const TANK_D = 0.5;
const STAND_H = 0.6;
const TANK_H = 0.5;
export const AQUARIUM_HEIGHT = STAND_H + TANK_H;

let glass: MeshBasicMaterial | null = null;
let water: MeshBasicMaterial | null = null;
const geometry = {
  fishBody: new SphereGeometry(0.035, 10, 8),
  fishTail: new ConeGeometry(0.03, 0.06, 8),
  rock: new SphereGeometry(0.07, 10, 8),
};

function glassMaterial(): MeshBasicMaterial {
  glass ??= new MeshBasicMaterial({
    color: '#CFE9F7',
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
  });
  return glass;
}
function waterMaterial(): MeshBasicMaterial {
  water ??= new MeshBasicMaterial({
    color: '#8FCBE6',
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  });
  return water;
}

function fish(color: string): Group {
  const g = new Group();
  const body = new Mesh(geometry.fishBody, toonMaterial(color));
  body.scale.set(1.5, 1, 0.7);
  const tail = new Mesh(geometry.fishTail, toonMaterial(color));
  tail.rotation.z = Math.PI / 2;
  tail.position.x = -0.065;
  for (const m of [body, tail]) {
    m.castShadow = false;
    m.userData.keep = true;
    g.add(m);
  }
  return g;
}

export function buildAquarium(finish: string): Aquarium {
  const group = new Group();
  group.name = 'Aquarium';
  // the cabinet: a body, a top and a kick
  box(group, TANK_W, STAND_H - 0.08, TANK_D, finish, 0, (STAND_H - 0.08) / 2 + 0.04, 0);
  box(group, TANK_W + 0.06, 0.04, TANK_D + 0.06, '#EFE6D2', 0, STAND_H - 0.02, 0);
  box(group, TANK_W - 0.06, 0.06, TANK_D - 0.06, '#3A3A3C', 0, 0.03, 0);
  // the tank: sand, a rock, two plants
  const base = STAND_H;
  box(group, TANK_W - 0.04, 0.04, TANK_D - 0.04, '#E8D3A8', 0, base + 0.02, 0).castShadow = false;
  const rock = new Mesh(geometry.rock, toonMaterial('#9BA3A8'));
  rock.scale.set(1.3, 0.8, 1);
  rock.position.set(-0.18, base + 0.07, 0.05);
  rock.castShadow = false;
  group.add(rock);
  for (const [x, z, h] of [
    [0.22, -0.08, 0.2],
    [0.3, 0.1, 0.14],
  ] as const) {
    const leaf = new Mesh(new ConeGeometry(0.035, h, 6), toonMaterial('#5FA873'));
    leaf.position.set(x, base + 0.04 + h / 2, z);
    leaf.castShadow = false;
    group.add(leaf);
  }
  // water and glass (see-through: left out of the merges)
  const wet = box(
    group,
    TANK_W - 0.04,
    TANK_H - 0.08,
    TANK_D - 0.04,
    waterMaterial(),
    0,
    base + 0.04 + (TANK_H - 0.08) / 2,
    0,
  );
  wet.castShadow = false;
  wet.userData.keep = true;
  const tank = box(group, TANK_W, TANK_H, TANK_D, glassMaterial(), 0, base + TANK_H / 2, 0);
  tank.castShadow = false;
  tank.userData.keep = true;
  // the light strip on the lid
  box(
    group,
    TANK_W + 0.02,
    0.025,
    TANK_D + 0.02,
    '#3A3A3C',
    0,
    base + TANK_H + 0.0125,
    0,
  ).castShadow = false;

  const fishes = [
    { g: fish('#E8A24A'), y: 0.22, z: 0.05, speed: 0.55, phase: 0 },
    { g: fish('#F2C94C'), y: 0.3, z: -0.08, speed: 0.4, phase: 2.1 },
    { g: fish('#D9684F'), y: 0.15, z: 0.0, speed: 0.7, phase: 4.2 },
  ];
  for (const f of fishes) {
    f.g.position.set(0, base + f.y, f.z);
    group.add(f.g);
  }
  const range = TANK_W / 2 - 0.12;
  return {
    group,
    swim(t) {
      for (const f of fishes) {
        // one lap = across and back; the fish turns at each end
        const u = ((((t * f.speed + f.phase) / 4) % 1) + 1) % 1;
        const forward = u < 0.5;
        const p = forward ? -1 + 4 * u : 3 - 4 * u;
        f.g.position.x = p * range;
        f.g.rotation.y = forward ? 0 : Math.PI;
        f.g.position.y = base + f.y + Math.sin((t * f.speed + f.phase) * 3) * 0.015;
      }
    },
  };
}
