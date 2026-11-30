// What the user holds (Crew House), as the first-person view sees it

import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
  type Camera,
} from 'three';
import { SPRAY_PALETTE } from '@shared/home/botsStencils';
import { toonMaterial } from '../../office/scene/style/toon';
import type { ToolId } from './toolBelt';
import type { ToyId } from './toyState';

export type HeldId = ToolId | ToyId;

const SKIN = '#F2C9A5';

function mesh(g: BufferGeometry, color: string, x = 0, y = 0, z = 0): Mesh {
  const m = new Mesh(g, toonMaterial(color));
  m.position.set(x, y, z);
  m.userData.noAO = true;
  return m;
}

function mitt(x: number, y: number, z: number, sleeve = '#E8744A'): Group {
  const g = new Group();
  g.add(mesh(new SphereGeometry(0.045, 10, 8), SKIN));
  const s = mesh(new CylinderGeometry(0.04, 0.046, 0.11, 10), sleeve, 0, 0, 0.1);
  s.rotation.x = Math.PI / 2;
  g.add(s);
  g.position.set(x, y, z);
  return g;
}

function camera(): Group {
  const g = new Group();
  g.add(mesh(new BoxGeometry(0.2, 0.11, 0.07), '#F3E6CF'));
  g.add(mesh(new BoxGeometry(0.202, 0.05, 0.072), '#7A5A44', 0, -0.022, 0));
  const lens = mesh(new CylinderGeometry(0.038, 0.042, 0.06, 20), '#3F3A3A', 0.02, -0.005, -0.06);
  lens.rotation.x = Math.PI / 2;
  g.add(lens);
  const ringM = mesh(new TorusGeometry(0.036, 0.006, 6, 20), '#C9A15B', 0.02, -0.005, -0.09);
  g.add(ringM);
  const glass = mesh(new CylinderGeometry(0.03, 0.03, 0.004, 20), '#7FA9C9', 0.02, -0.005, -0.092);
  glass.rotation.x = Math.PI / 2;
  g.add(glass);
  g.add(mesh(new BoxGeometry(0.04, 0.025, 0.01), '#9CC3DD', -0.065, 0.03, -0.036));
  const button = mesh(new CylinderGeometry(0.011, 0.011, 0.014, 10), '#E8744A', 0.07, 0.062, 0);
  button.name = 'button';
  g.add(button);
  g.add(mesh(new BoxGeometry(0.012, 0.02, 0.02), '#C9A15B', -0.105, 0.03, 0));
  g.add(mitt(-0.1, -0.03, 0.03));
  g.add(mitt(0.1, -0.03, 0.03));
  return g;
}

function wateringCan(): Group {
  const g = new Group();
  g.add(mesh(new CylinderGeometry(0.075, 0.085, 0.15, 18), '#8FB89A'));
  g.add(mesh(new CylinderGeometry(0.087, 0.087, 0.018, 18), '#C9A15B', 0, -0.05, 0));
  g.add(mesh(new CylinderGeometry(0.06, 0.075, 0.02, 18), '#7EA88A', 0, 0.083, 0));
  const spout = mesh(new CylinderGeometry(0.012, 0.018, 0.24, 10), '#8FB89A', 0, 0.02, -0.15);
  spout.rotation.x = -Math.PI / 2 + 0.55;
  g.add(spout);
  const rose = mesh(new CylinderGeometry(0.026, 0.016, 0.03, 12), '#C9A15B', 0, 0.09, -0.255);
  rose.rotation.x = -Math.PI / 2 + 0.55;
  rose.name = 'rose';
  g.add(rose);
  const handle = mesh(new TorusGeometry(0.06, 0.011, 8, 16, Math.PI), '#7EA88A', 0, 0.06, 0.07);
  handle.rotation.y = Math.PI / 2;
  g.add(handle);
  g.add(mitt(0, 0.1, 0.08));
  return g;
}

// A soft two-tone toy ball (coral with a cream band), held in one hand.
function ball(): Group {
  const g = new Group();
  const b = mesh(new SphereGeometry(0.11, 18, 14), '#F28B82');
  b.name = 'ball';
  const band = mesh(new TorusGeometry(0.108, 0.018, 8, 24), '#FFF1D6');
  band.rotation.x = Math.PI / 2.4;
  b.add(band);
  g.add(b);
  g.add(mitt(0.0, -0.12, 0.05));
  return g;
}

function sprayCan(): Group {
  const g = new Group();
  const body = mesh(new CylinderGeometry(0.05, 0.05, 0.19, 16), '#E9EDF2');
  body.name = 'body';
  g.add(body);
  const band = mesh(new CylinderGeometry(0.0515, 0.0515, 0.09, 16), SPRAY_PALETTE[0], 0, 0.0, 0);
  band.name = 'band';
  g.add(band);
  g.add(mesh(new CylinderGeometry(0.036, 0.05, 0.04, 16), '#CFD3DC', 0, 0.115, 0));
  g.add(mesh(new CylinderGeometry(0.04, 0.04, 0.05, 16), '#4A3B32', 0, 0.16, 0));
  const nozzle = mesh(new CylinderGeometry(0.012, 0.012, 0.04, 8), '#CFD3DC', 0, 0.17, -0.04);
  nozzle.rotation.x = Math.PI / 2;
  nozzle.name = 'nozzle';
  g.add(nozzle);
  g.add(mitt(0.0, -0.02, 0.07));
  return g;
}

function shovel(): Group {
  const g = new Group();
  const handle = mesh(new CylinderGeometry(0.018, 0.018, 0.86, 8), '#B98F62');
  g.add(handle);
  const grip = mesh(new TorusGeometry(0.05, 0.016, 6, 14), '#B98F62', 0, 0.44, 0);
  g.add(grip);
  g.add(mesh(new BoxGeometry(0.2, 0.26, 0.018), '#9BA3B5', 0, -0.52, 0));
  g.add(mesh(new BoxGeometry(0.2, 0.04, 0.05), '#CFD3DC', 0, -0.4, 0));
  g.add(mitt(0.0, 0.32, 0.0));
  g.add(mitt(0.0, -0.02, 0.0));
  return g;
}

interface Held {
  group: Group;
  at: [number, number, number];
}

const BUILD: Record<HeldId, () => Group> = {
  camera,
  can: wateringCan,
  ball,
  spray: sprayCan,
  shovel,
};

/** Rest positions in the camera's frame */
const AT: Readonly<Record<HeldId, [number, number, number]>> = {
  camera: [0.2, -0.22, -0.52],
  can: [0.26, -0.24, -0.5],
  ball: [0.24, -0.2, -0.48],
  spray: [0.22, -0.2, -0.42],
  shovel: [0.3, -0.14, -0.55],
};

const SCALE: Readonly<Record<HeldId, number>> = {
  camera: 0.48,
  can: 0.62,
  ball: 0.5,
  spray: 0.62,
  shovel: 0.62,
};

const BASE_ROT: Readonly<Record<HeldId, [number, number, number]>> = {
  camera: [0.08, -0.2, 0.04],
  can: [0.05, 0.35, -0.05],
  ball: [0, 0, 0],
  spray: [0.2, 0.15, -0.1],
  shovel: [0.1, 0, 0.12],
};

export class ViewModel {
  readonly group = new Group();
  private readonly held = new Map<HeldId, Held>();
  private current: HeldId | null = null;
  // 0 hidden below the view .. 1 in the hand.
  private raise = 0;
  private use = 0;
  private useLen = 0.4;
  private clock = 0;
  reduced = false;
  // How far the user is walking (0 standing .. 1 jogging): the sway.
  walk = 0;
  ballOut = false;
  aim = 0;

  constructor(ids: readonly HeldId[]) {
    this.group.name = 'HeldViewModel';
    for (const id of ids) {
      const g = BUILD[id]();
      g.visible = false;
      g.scale.setScalar(SCALE[id]);
      this.group.add(g);
      this.held.set(id, { group: g, at: AT[id] });
    }
    this.group.visible = false;
    this.group.traverse((o) => {
      o.frustumCulled = false;
      o.renderOrder = 30;
    });
  }

  // Hang it on the camera (once); the first-person camera is a child of the scene's root in the
  // house
  attach(camera: Camera): void {
    if (this.group.parent !== camera) camera.add(this.group);
  }

  setEquipped(id: HeldId | null): void {
    if (id === this.current) return;
    this.current = id;
    for (const [k, h] of this.held) h.group.visible = k === id;
    this.raise = this.reduced ? 1 : 0;
    this.use = 0;
    this.group.visible = id !== null;
  }

  setSprayColor(hex: string): void {
    const g = this.held.get('spray')?.group;
    const band = g?.getObjectByName('band') as Mesh | undefined;
    if (band) band.material = toonMaterial(hex);
  }

  // Start the use animation lasting `seconds`.
  trigger(seconds: number): void {
    this.use = 1;
    this.useLen = Math.max(0.15, seconds);
  }

  muzzle(out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
    const h = this.current ? this.held.get(this.current) : null;
    if (!h) return Object.assign(out, { x: 0.15, y: -0.12, z: -0.7 });
    switch (this.current) {
      case 'can':
        return Object.assign(out, { x: h.at[0], y: h.at[1] + 0.06, z: h.at[2] - 0.17 });
      case 'spray':
        return Object.assign(out, { x: h.at[0] - 0.01, y: h.at[1] + 0.06, z: h.at[2] - 0.1 });
      default:
        return Object.assign(out, { x: h.at[0], y: h.at[1] + 0.05, z: h.at[2] - 0.2 });
    }
  }

  update(dt: number): void {
    const id = this.current;
    if (!id) return;
    const h = this.held.get(id) as Held;
    this.clock += dt;
    this.raise = Math.min(1, this.raise + dt * (this.reduced ? 20 : 4.5));
    const ease = 1 - Math.pow(1 - this.raise, 3);
    if (this.use > 0) this.use = Math.max(0, this.use - dt / this.useLen);
    const u = 1 - this.use;
    let x = h.at[0];
    let y = h.at[1] - (1 - ease) * 0.45;
    let z = h.at[2];
    let rx = BASE_ROT[id][0];
    const ry = BASE_ROT[id][1];
    let rz = BASE_ROT[id][2];
    const sway = this.reduced ? 0 : 1 - this.aim * 0.8;
    const bob = Math.sin(this.clock * (4 + this.walk * 5)) * 0.006 * (0.3 + this.walk) * sway;
    y += bob + Math.sin(this.clock * 1.3) * 0.002 * sway;
    x += Math.cos(this.clock * (2 + this.walk * 2.5)) * 0.004 * (0.3 + this.walk) * sway;
    if (id === 'camera') {
      // zoomed in: the camera comes up and out of the way of the frame
      y -= this.aim * 0.1;
    }
    const ballMesh = id === 'ball' ? h.group.getObjectByName('ball') : null;
    if (ballMesh) ballMesh.visible = !this.ballOut;
    if (this.use > 0 && !this.reduced) {
      switch (id) {
        case 'camera': {
          // a little lift to the eye and the click of the button
          const lift = Math.sin(Math.min(1, u * 2.2) * Math.PI);
          y += 0.035 * lift;
          const button = h.group.getObjectByName('button');
          if (button) button.position.y = 0.062 - (u < 0.25 ? 0.006 : 0);
          break;
        }
        case 'can': {
          // tip forward to pour, hold, then come back
          const tip = u < 0.2 ? u / 0.2 : u > 0.8 ? (1 - u) / 0.2 : 1;
          rx += 0.75 * tip;
          rz -= 0.1 * tip;
          z -= 0.05 * tip;
          y += 0.03 * tip;
          break;
        }
        case 'ball': {
          // wind back, then toss forward and up
          const back = Math.min(1, u / 0.4);
          const fwd = u < 0.4 ? 0 : Math.min(1, (u - 0.4) / 0.2);
          z += 0.07 * back * (1 - fwd) - 0.16 * fwd * (1 - Math.max(0, (u - 0.75) / 0.25));
          y -= 0.05 * back * (1 - fwd) - 0.06 * fwd;
          rx += 0.4 * back * (1 - fwd) - 0.3 * fwd;
          break;
        }
        case 'spray': {
          rz += Math.sin(u * 40) * 0.12 * (1 - u);
          y += Math.sin(u * 30) * 0.008 * (1 - u);
          break;
        }
        case 'shovel': {
          const wind = Math.min(1, u / 0.45);
          const hit = u < 0.45 ? 0 : Math.min(1, (u - 0.45) / 0.18);
          rx +=
            -0.9 * Math.sin(wind * Math.PI * 0.5) * (1 - hit) +
            0.55 * hit * (1 - Math.max(0, (u - 0.75) / 0.25));
          y += 0.1 * (1 - hit) * wind - 0.07 * hit * (1 - Math.max(0, (u - 0.75) / 0.25));
          z -= 0.08 * hit;
          break;
        }
      }
    } else if (id === 'camera') {
      const button = h.group.getObjectByName('button');
      if (button) button.position.y = 0.062;
    }
    h.group.position.set(x, y, z);
    h.group.rotation.set(rx, ry, rz);
  }

  dispose(): void {
    this.group.traverse((o) => {
      const m = o as Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
    this.group.removeFromParent();
  }
}
