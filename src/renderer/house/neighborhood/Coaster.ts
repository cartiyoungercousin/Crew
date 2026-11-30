// The rooftop mini coaster of Bot Summit, drawn (Crew House bot street)

import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  Object3D,
  Quaternion,
  TubeGeometry,
  Vector3,
} from 'three';
import { toonMaterial } from '../../office/scene/style/toon';
import { COASTER_LIFT, CoasterTrack, type Frame } from './coasterTrack';

const RAIL_GAP = 0.2;
const TIE_EVERY = 0.42;
const SUPPORT_EVERY = 1.25;
const SEAT_LIFT = 0.3;

const _m = new Matrix4();
const _q = new Quaternion();
const _s = new Vector3(1, 1, 1);
const _p = new Vector3();
const _x = new Vector3();
const _y = new Vector3();
const _z = new Vector3();

export class Coaster {
  readonly group = new Group();
  readonly track = new CoasterTrack(480);
  readonly cart = new Group();
  /** Lap fraction 0..1 */
  u = 0.02;
  private readonly geos: BufferGeometry[] = [];
  private readonly frame: Frame = {
    p: new Vector3(),
    t: new Vector3(),
    up: new Vector3(),
    side: new Vector3(),
  };

  constructor(
    accent: string,
    readonly baseY = 0,
  ) {
    this.group.name = 'Coaster';
    const track = this.track;
    const steel = toonMaterial('#CFD3DC');
    const timber = toonMaterial('#B98F62');
    const dark = toonMaterial('#6B6F80');
    const acc = toonMaterial(accent);

    // rails: a tube along each offset curve
    for (const sgn of [-1, 1]) {
      const pts = track.frames.map((f) =>
        f.p
          .clone()
          .addScaledVector(f.side, sgn * RAIL_GAP)
          .addScaledVector(f.up, 0.04),
      );
      const curve = new CatmullRomCurve3(pts, true, 'centripetal');
      const tube = new TubeGeometry(curve, 360, 0.034, 6, true);
      this.geos.push(tube);
      const rail = new Mesh(tube, steel);
      rail.castShadow = true;
      this.group.add(rail);
    }
    // a centre spine under the rails (the thing the cart rides on, and what the supports hold)
    {
      const pts = track.frames.map((f) => f.p.clone().addScaledVector(f.up, -0.06));
      const curve = new CatmullRomCurve3(pts, true, 'centripetal');
      const tube = new TubeGeometry(curve, 360, 0.03, 5, true);
      this.geos.push(tube);
      const spine = new Mesh(tube, acc);
      spine.castShadow = true;
      this.group.add(spine);
    }

    // ties
    const ties = Math.floor(track.length / TIE_EVERY);
    const tieGeo = new BoxGeometry(RAIL_GAP * 2 + 0.12, 0.035, 0.06);
    this.geos.push(tieGeo);
    const tieMesh = new InstancedMesh(tieGeo, timber, ties);
    for (let i = 0; i < ties; i++) {
      const f = track.frameAt(i / ties);
      tieMesh.setMatrixAt(i, basis(f, f.p, 0));
    }
    tieMesh.instanceMatrix.needsUpdate = true;
    tieMesh.frustumCulled = false;
    this.group.add(tieMesh);

    const posts: { x: number; z: number; h: number }[] = [];
    const n = Math.floor(track.length / SUPPORT_EVERY);
    for (let i = 0; i < n; i++) {
      const f = track.frameAt(i / n);
      if (f.p.y < 0.55 + COASTER_LIFT) continue;
      if (f.up.y < 0.4) continue; // upside down in the loop: held from the sides
      posts.push({ x: f.p.x, z: f.p.z, h: f.p.y - 0.06 - 0.16 });
    }
    const postGeo = new CylinderGeometry(0.05, 0.065, 1, 7);
    postGeo.translate(0, 0.5, 0);
    this.geos.push(postGeo);
    const postMesh = new InstancedMesh(postGeo, dark, posts.length);
    posts.forEach((p, i) => {
      _m.compose(_p.set(p.x, 0.16, p.z), _q.identity(), _s.set(1, p.h, 1));
      postMesh.setMatrixAt(i, _m);
    });
    postMesh.instanceMatrix.needsUpdate = true;
    postMesh.frustumCulled = false;
    this.group.add(postMesh);

    // the base deck the whole ride stands on
    const base = new BoxGeometry(9.8, 0.16, 7.2);
    this.geos.push(base);
    const baseMesh = new Mesh(base, timber);
    baseMesh.position.set(-0.1, 0.08, -0.05);
    baseMesh.castShadow = true;
    baseMesh.receiveShadow = true;
    this.group.add(baseMesh);
    const trim = new BoxGeometry(9.9, 0.07, 7.3);
    this.geos.push(trim);
    const trimMesh = new Mesh(trim, acc);
    trimMesh.position.set(-0.1, 0.03, -0.05);
    this.group.add(trimMesh);

    this.buildCart(acc, toonMaterial('#FFF1D6'), dark);
    this.group.add(this.cart);
    this.group.traverse((o) => {
      o.userData.noAO = true;
    });
    this.placeCart();
  }

  private buildCart(
    acc: ReturnType<typeof toonMaterial>,
    cream: ReturnType<typeof toonMaterial>,
    dark: ReturnType<typeof toonMaterial>,
  ): void {
    const body = new BoxGeometry(0.52, 0.2, 0.95);
    this.geos.push(body);
    const b = new Mesh(body, acc);
    b.position.set(0, 0.17, 0);
    b.castShadow = true;
    this.cart.add(b);
    const nose = new BoxGeometry(0.4, 0.14, 0.22);
    this.geos.push(nose);
    const n = new Mesh(nose, acc);
    n.position.set(0, 0.15, 0.55);
    this.cart.add(n);
    const seat = new BoxGeometry(0.42, 0.06, 0.4);
    this.geos.push(seat);
    const s = new Mesh(seat, cream);
    s.position.set(0, 0.29, -0.05);
    this.cart.add(s);
    const back = new BoxGeometry(0.42, 0.34, 0.06);
    this.geos.push(back);
    const bk = new Mesh(back, cream);
    bk.position.set(0, 0.46, -0.27);
    this.cart.add(bk);
    // the safety bar over the lap
    const bar = new BoxGeometry(0.5, 0.05, 0.05);
    this.geos.push(bar);
    const br = new Mesh(bar, dark);
    br.position.set(0, 0.42, 0.2);
    this.cart.add(br);
    const post = new BoxGeometry(0.05, 0.16, 0.05);
    this.geos.push(post);
    const pm = new Mesh(post, dark);
    pm.position.set(0, 0.34, 0.2);
    this.cart.add(pm);
    // wheels at the corners
    const wheel = new CylinderGeometry(0.07, 0.07, 0.05, 10);
    wheel.rotateZ(Math.PI / 2);
    this.geos.push(wheel);
    for (const x of [-0.27, 0.27])
      for (const z of [-0.32, 0.34]) {
        const w = new Mesh(wheel, dark);
        w.position.set(x, 0.08, z);
        this.cart.add(w);
      }
  }

  // Where the rider's seat is, in the coaster's frame: the position (on the seat) and the cart's
  // own basis.
  seatFrame(): Frame {
    const f = this.track.frameAt(this.u, this.frame);
    return f;
  }

  seatLift(): number {
    return SEAT_LIFT;
  }

  private placeCart(): void {
    const f = this.track.frameAt(this.u, this.frame);
    // the cart's +z is forward, +y up, +x to the cart's left
    _z.copy(f.t);
    _y.copy(f.up);
    _x.copy(f.side);
    _m.makeBasis(_x, _y, _z);
    this.cart.quaternion.setFromRotationMatrix(_m);
    this.cart.position.copy(f.p);
  }

  update(dt: number): void {
    this.u = this.track.advance(this.u, dt);
    this.placeCart();
  }

  hipsPoint(out: Vector3): Vector3 {
    const f = this.frame;
    return out
      .copy(f.p)
      .addScaledVector(f.up, SEAT_LIFT + 0.02)
      .addScaledVector(f.t, -0.05);
  }

  dispose(): void {
    for (const g of this.geos) g.dispose();
    this.group.traverse((o) => {
      const m = o as Mesh;
      if (m.isMesh && Array.isArray(m.material) === false) {
        // toon materials are shared by look: never disposed here
      }
    });
    this.group.removeFromParent();
  }
}

function basis(f: Frame, at: Vector3, lift: number): Matrix4 {
  _x.copy(f.side);
  _y.copy(f.up);
  _z.copy(f.t);
  const m = new Matrix4().makeBasis(_x, _y, _z);
  m.setPosition(at.x + f.up.x * lift, at.y + f.up.y * lift, at.z + f.up.z * lift);
  return m;
}

export type { Object3D };
