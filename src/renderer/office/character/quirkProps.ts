import {
  Color,
  Group,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  type BufferGeometry,
  type Object3D,
} from 'three';
import { disposeToon, toonModel, type ToonResult } from './glbToon';
import { personalityOf } from './personality';
import { DESK_TOP_Y } from '../scene/deskLayout';

/** Where the duck sits, in the desk's own frame */
export const DUCK_SPOT = { x: 0.78, z: 1.6 } as const;
const DUCK_SIZE = 0.12;
const SHOW_FROM = 0.15;
const SHOW_UNTIL = 3.6;
const PAT_FROM = 2.5;
const PAT_UNTIL = 3.3;

export function buildDuck(): { group: Group; toon: ToonResult } {
  const group = new Group();
  group.name = 'QuirkDuck';
  const part = (
    geometry: BufferGeometry,
    color: string,
    x: number,
    y: number,
    z: number,
    sx = 1,
    sy = sx,
    sz = sx,
  ) => {
    const mesh = new Mesh(geometry, new MeshStandardMaterial({ color: new Color(color) }));
    mesh.name = `duck_${color.slice(1)}`;
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    group.add(mesh);
    return mesh;
  };
  const s = DUCK_SIZE;
  const yellow = '#f6cb3c';
  const orange = '#f08a24';
  part(new SphereGeometry(1, 20, 14), yellow, 0, s * 0.3, 0, s * 0.3, s * 0.26, s * 0.34);
  part(new SphereGeometry(1, 18, 12), yellow, 0, s * 0.62, s * 0.1, s * 0.19);
  // the tail tip
  part(new SphereGeometry(1, 10, 8), yellow, 0, s * 0.4, -s * 0.31, s * 0.09, s * 0.1, s * 0.12);
  // the beak points forward (+z), the eyes sit either side of it
  part(new SphereGeometry(1, 12, 8), orange, 0, s * 0.58, s * 0.27, s * 0.1, s * 0.045, s * 0.09);
  for (const side of [-1, 1])
    part(new SphereGeometry(1, 8, 6), '#2b1d16', side * s * 0.08, s * 0.67, s * 0.23, s * 0.025);
  group.rotation.y = Math.PI / 2; // faces the seat (desk-local +x)
  const toon = toonModel(group, 0.0035);
  return { group, toon };
}

export class QuirkProps {
  private readonly duck: { group: Group; toon: ToonResult } | null;
  private amount = 0;

  constructor(desk: Object3D, kind: 'duck' | null) {
    this.duck = kind === 'duck' ? buildDuck() : null;
    if (this.duck) {
      this.duck.group.position.set(DUCK_SPOT.x, DESK_TOP_Y, DUCK_SPOT.z);
      this.duck.group.visible = false;
      desk.add(this.duck.group);
    }
  }

  update(dt: number, ref: string | null, elapsed: number): void {
    const duck = this.duck;
    if (!duck) return;
    const want =
      ref === 'proc:quirk.theo.duck' && elapsed > SHOW_FROM && elapsed < SHOW_UNTIL ? 1 : 0;
    this.amount += (want - this.amount) * Math.min(1, dt * 7);
    if (Math.abs(want - this.amount) < 0.004) this.amount = want;
    duck.group.visible = this.amount > 0.01;
    if (!duck.group.visible) return;
    const pat =
      want === 1 && elapsed > PAT_FROM && elapsed < PAT_UNTIL
        ? Math.sin(((elapsed - PAT_FROM) / (PAT_UNTIL - PAT_FROM)) * Math.PI)
        : 0;
    const a = Math.max(0.001, this.amount);
    duck.group.scale.set(a * (1 + 0.06 * pat), a * (1 - 0.14 * pat), a * (1 + 0.06 * pat));
  }

  dispose(): void {
    if (!this.duck) return;
    this.duck.group.removeFromParent();
    this.duck.group.traverse((o) => {
      const mesh = o as Mesh;
      if (mesh.isMesh) mesh.geometry.dispose();
    });
    disposeToon(this.duck.toon);
  }
}

export function quirkPropFor(
  characterId: string | null | undefined,
  desk: Object3D,
): QuirkProps | null {
  const prop = personalityOf(characterId)?.quirk.prop;
  return prop === 'duck' ? new QuirkProps(desk, 'duck') : null;
}
