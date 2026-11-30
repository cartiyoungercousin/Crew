// What the user holds (Crew House), as the first-person view sees it

import { capHeldBright } from './heldBright';
import {
  BoxGeometry,
  CircleGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  Mesh,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
  type Camera,
  type Material,
} from 'three';
import { SPRAY_PALETTE } from '@shared/home/botsStencils';
import { toonMaterial } from '../../office/scene/style/toon';
import { cuppedHand } from './handModel';
import type { ToolId } from './toolBelt';
import type { ToyId } from './toyState';

export type HeldId = ToolId | ToyId;

const SKIN = '#F2C9A5';
const _p = new Vector3();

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

const RING_Y = 0.2;

function bubbleWand(film: Material | null): Group {
  const g = new Group();
  g.add(mesh(new CylinderGeometry(0.011, 0.013, 0.3, 10), '#B8A4E3', 0, 0.03, 0));
  for (let i = 0; i < 4; i++)
    g.add(mesh(new CylinderGeometry(0.0135, 0.0135, 0.016, 10), '#FFF1D6', 0, -0.06 + i * 0.05, 0));
  const ring = mesh(new TorusGeometry(0.06, 0.009, 8, 28), '#F6B26B', 0, RING_Y, 0);
  ring.name = 'ring';
  g.add(ring);
  if (film) {
    const disc = new Mesh(new CircleGeometry(0.056, 24), film);
    disc.position.set(0, RING_Y, 0);
    disc.name = 'film';
    disc.userData.noAO = true;
    g.add(disc);
  }
  g.add(mitt(0, -0.1, 0.03));
  return g;
}

function ball(): Group {
  const g = new Group();
  const holder = new Group();
  holder.name = 'ball';
  const plain = new Group();
  plain.name = 'plain';
  plain.add(mesh(new SphereGeometry(0.11, 18, 14), '#F28B82'));
  const band = mesh(new TorusGeometry(0.109, 0.012, 8, 28), '#FFF1D6');
  band.rotation.x = Math.PI / 2.4;
  plain.add(band);
  const snow = new Group();
  snow.name = 'snow';
  snow.visible = false;
  snow.add(mesh(new IcosahedronGeometry(0.115, 1), '#F4F8FF'));
  for (const [x, y, z] of [
    [0.07, 0.07, 0.07],
    [-0.08, -0.03, 0.07],
    [0.02, -0.09, 0.07],
  ] as const)
    snow.add(mesh(new IcosahedronGeometry(0.035, 0), '#DCE8F7', x, y, z));
  holder.add(plain, snow);
  g.add(holder);
  g.add(cuppedHand(0.11));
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

interface Held {
  group: Group;
  at: [number, number, number];
}

const BUILD: Record<HeldId, (film: Material | null) => Group> = {
  camera,
  bubbles: bubbleWand,
  ball,
  spray: sprayCan,
};

const AT: Readonly<Record<HeldId, [number, number, number]>> = {
  camera: [0.2, -0.22, -0.52],
  bubbles: [0.22, -0.23, -0.46],
  ball: [0.24, -0.2, -0.48],
  spray: [0.22, -0.2, -0.42],
};

const SCALE: Readonly<Record<HeldId, number>> = {
  camera: 0.48,
  bubbles: 0.62,
  ball: 0.5,
  spray: 0.62,
};

const BASE_ROT: Readonly<Record<HeldId, [number, number, number]>> = {
  camera: [0.08, -0.2, 0.04],
  bubbles: [-0.15, 0.1, 0.12],
  ball: [0, 0, 0],
  spray: [0.2, 0.15, -0.1],
};

export class ViewModel {
  readonly group = new Group();
  private readonly held = new Map<HeldId, Held>();
  private current: HeldId | null = null;
  private raise = 0;
  private use = 0;
  private useLen = 0.4;
  private clock = 0;
  reduced = false;
  /** How far the user is walking (0 standing .. 1 jogging): the sway */
  walk = 0;
  // The ball is out of the hand (the held ball hides).
  ballOut = false;
  aim = 0;
  charge = 0;
  blowing = false;
  private snow = false;
  private blowK = 0;

  constructor(ids: readonly HeldId[], film: Material | null = null) {
    this.group.name = 'HeldViewModel';
    for (const id of ids) {
      const g = BUILD[id](film);
      g.visible = false;
      g.scale.setScalar(SCALE[id]);
      this.group.add(g);
      this.held.set(id, { group: g, at: AT[id] });
    }
    this.group.visible = false;
    capHeldBright(this.group);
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

  setSnow(on: boolean): void {
    if (on === this.snow) return;
    this.snow = on;
    const g = this.held.get('ball')?.group;
    const holder = g?.getObjectByName('ball');
    if (!holder) return;
    const plain = holder.getObjectByName('plain');
    const snowball = holder.getObjectByName('snow');
    if (plain) plain.visible = !on;
    if (snowball) snowball.visible = on;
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
      case 'bubbles': {
        // the ring, wherever the wand is right now
        const ring = h.group.getObjectByName('ring');
        if (ring) {
          ring.getWorldPosition(_p);
          return this.group.parent
            ? Object.assign(out, this.group.parent.worldToLocal(_p))
            : Object.assign(out, { x: h.at[0], y: h.at[1] + RING_Y * 0.6, z: h.at[2] });
        }
        return Object.assign(out, { x: h.at[0], y: h.at[1] + RING_Y * 0.6, z: h.at[2] });
      }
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
    if (id === 'ball' && this.charge > 0 && !this.ballOut) {
      // winding up: the ball draws back over the shoulder, and trembles a little at full power
      const c = this.charge;
      const shake = !this.reduced && c > 0.95 ? Math.sin(this.clock * 60) * 0.003 : 0;
      z += 0.03 * c;
      y += 0.03 * c + shake;
      x += 0.05 * c;
      rx += 0.5 * c;
    }
    if (id === 'bubbles') {
      // blowing: the wand comes up in front of the mouth and sways gently; the film shimmers
      this.blowK += ((this.blowing ? 1 : 0) - this.blowK) * Math.min(1, dt * 10);
      const k = this.blowK;
      x -= 0.14 * k;
      y += 0.11 * k;
      z -= 0.02 * k;
      rz -= 0.1 * k + (this.reduced ? 0 : Math.sin(this.clock * 7) * 0.05 * k);
      const film = h.group.getObjectByName('film');
      if (film && !this.reduced) {
        const s = 1 + Math.sin(this.clock * 13) * 0.04 * k;
        film.scale.set(s, 1 / s, 1);
      }
    }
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
        case 'bubbles': {
          // a quick swish forward (the big bubble)
          const swish = Math.sin(Math.min(1, u * 1.6) * Math.PI);
          z -= 0.08 * swish;
          rx -= 0.35 * swish;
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
