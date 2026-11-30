import {
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  DoubleSide,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  type BufferGeometry,
  type Material,
  type Object3D,
} from 'three';
import { addOutline } from '../../office/scene/style/outline';
import { toonMaterial } from '../../office/scene/style/toon';
import type { Prop } from '../sim/Buddy';
import { PROP_SIZE, type AttachSlot, type PropKind } from '../sim/vocab';
import { easeOutBack, smooth } from '../world/math';

// Rig units a standing mini is tall: the unit props are authored in.
export const RIG_H = 1.4;
const PROP_OUTLINE_THICKNESS = 0.016;
const INK = '#5a4636';

export interface PropObject {
  readonly group: Group;
  update(p: Prop, dt: number): void;
  dispose(): void;
}

class Kit {
  readonly geometries: BufferGeometry[] = [];
  readonly materials: Material[] = [];
  readonly textures: CanvasTexture[] = [];
  readonly group = new Group();

  mat(color: number | string): ReturnType<typeof toonMaterial> {
    const m = toonMaterial(color, { unique: true });
    this.materials.push(m);
    return m;
  }
  basic(
    color: number | string,
    opts: { transparent?: boolean; opacity?: number } = {},
  ): MeshBasicMaterial {
    const m = new MeshBasicMaterial({ color, toneMapped: false, ...opts });
    this.materials.push(m);
    return m;
  }
  mesh<T extends BufferGeometry>(g: T, m: Material, parent: Object3D, x = 0, y = 0, z = 0): Mesh {
    this.geometries.push(g);
    const me = new Mesh(g, m);
    me.position.set(x, y, z);
    parent.add(me);
    return me;
  }
  tex(canvas: HTMLCanvasElement): CanvasTexture {
    const t = new CanvasTexture(canvas);
    t.colorSpace = SRGBColorSpace;
    this.textures.push(t);
    return t;
  }
  sprite(canvas: HTMLCanvasElement, w: number, h: number): Sprite {
    const s = new Sprite(
      new SpriteMaterial({ map: this.tex(canvas), transparent: true, depthWrite: false }),
    );
    this.materials.push(s.material);
    s.scale.set(w, h, 1);
    return s;
  }
  outline(root: Object3D = this.group): void {
    addOutline(root, PROP_OUTLINE_THICKNESS, INK);
  }
  dispose(): void {
    this.group.traverse((o) => {
      if (o.userData.isOutline) (o as Mesh).geometry.dispose();
    });
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.group.removeFromParent();
  }
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  return [c, g];
}

const size = (kind: PropKind): number => PROP_SIZE[kind] * RIG_H;

function ball(): PropObject {
  const k = new Kit();
  const r = size('ball') / 2;
  const body = new Group();
  body.position.y = r;
  k.group.add(body);
  k.mesh(new SphereGeometry(r, 16, 12), k.mat('#fffdf6'), body);
  const dark = k.mat('#4a3b32');
  // Five dark patches around the ball
  const dirs: [number, number, number][] = [
    [0, 0.2, 1],
    [0.95, 0.2, 0.3],
    [-0.95, 0.1, 0.35],
    [0.5, 0.95, -0.2],
    [-0.4, -0.9, 0.3],
  ];
  for (const [x, y, z] of dirs) {
    const len = Math.hypot(x, y, z);
    const patch = k.mesh(
      new CircleGeometry(r * 0.33, 5),
      dark,
      body,
      (x / len) * r * 1.003,
      (y / len) * r * 1.003,
      (z / len) * r * 1.003,
    );
    patch.lookAt(x * 4, y * 4 + r, z * 4);
    patch.userData.noOutline = true;
  }
  k.outline();
  return {
    group: k.group,
    update(p) {
      body.rotation.z = -p.rot;
      body.rotation.y = p.rot * 0.4;
    },
    dispose: () => k.dispose(),
  };
}

function net(): PropObject {
  const k = new Kit();
  const h = size('net') * 0.62;
  const d = size('net') * 0.95;
  const [c, g] = canvas(96, 64);
  g.strokeStyle = 'rgba(255,255,255,0.95)';
  g.lineWidth = 3;
  for (let x = 0; x <= 96; x += 12) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, 64);
    g.stroke();
  }
  for (let y = 0; y <= 64; y += 12) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(96, y);
    g.stroke();
  }
  const mesh = new Group();
  k.group.add(mesh);
  const shape = new Shape();
  shape.moveTo(0, 0);
  shape.lineTo(0, h);
  shape.lineTo(-d, h * 0.72);
  shape.lineTo(-d, 0);
  shape.closePath();
  const geo = new ShapeGeometry(shape);
  // Planar UVs from the bounding box so the grid fills the trapezoid.
  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + d) / d, pos.getY(i) / h);
  const mat = new MeshBasicMaterial({
    map: k.tex(c),
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    toneMapped: false,
  });
  k.materials.push(mat);
  k.mesh(geo, mat, mesh, 0, 0, -0.02);
  const white = k.mat('#fffdf6');
  const t = 0.035;
  k.mesh(new BoxGeometry(t, h, t), white, mesh, 0, h / 2, 0);
  const len = Math.hypot(d, h * 0.28);
  const top = k.mesh(new BoxGeometry(len, t, t), white, mesh, -d / 2, h * 0.86, 0);
  top.rotation.z = Math.atan2(h * 0.28, d);
  k.mesh(new BoxGeometry(t, h * 0.72, t), white, mesh, -d, h * 0.36, 0);
  k.outline(mesh);
  return {
    group: k.group,
    update(p) {
      // Unfolds from the wall: the frame grows out sideways with a little overshoot, then ripples
      // when scored on
      const a = easeOutBack(p.a);
      mesh.scale.set(Math.max(0.001, a), Math.max(0.001, 0.35 + 0.65 * smooth(p.a * 1.5)), 1);
      const ripple = p.b > 0 ? Math.sin(p.t * 30) * 0.03 * Math.exp(-(p.t % 4) * 3) : 0;
      mat.opacity = 0.82 + (p.b > 0 ? 0.1 : 0);
      mesh.rotation.z = ripple;
    },
    dispose: () => k.dispose(),
  };
}

function laptop(): PropObject {
  const k = new Kit();
  const w = size('laptop');
  const silver = k.mat('#dcd6cc');
  k.mesh(new BoxGeometry(w, 0.025, w * 0.7), silver, k.group, 0, 0.0125, 0);
  const lid = new Group();
  lid.position.set(0, 0.025, -w * 0.33);
  lid.rotation.x = -0.28;
  k.group.add(lid);
  k.mesh(new BoxGeometry(w, w * 0.66, 0.02), silver, lid, 0, w * 0.33, 0);
  const screen = k.basic(0x9fd8ff);
  const sc = k.mesh(new BoxGeometry(w * 0.88, w * 0.54, 0.004), screen, lid, 0, w * 0.33, 0.012);
  sc.userData.noOutline = true;
  // The blue glow spilling out of the screen: a soft sprite behind the lid
  const [c, g] = canvas(64, 64);
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, 'rgba(120,200,255,0.55)');
  grad.addColorStop(1, 'rgba(120,200,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const glow = k.sprite(c, w * 2.1, w * 1.7);
  glow.position.set(0, w * 0.4, 0.15);
  k.group.add(glow);
  k.outline();
  return {
    group: k.group,
    update(p) {
      screen.color.setRGB(0.55 + 0.1 * p.a, 0.8 + 0.08 * p.a, 1);
      glow.material.opacity = 0.55 + 0.35 * p.a;
    },
    dispose: () => k.dispose(),
  };
}

function flag(): PropObject {
  const k = new Kit();
  const h = size('flag');
  const pole = k.mat('#e8d7bf');
  k.mesh(new CylinderGeometry(0.018, 0.018, h, 8), pole, k.group, 0, h / 2, 0);
  const cloth = new Group();
  cloth.position.set(0.015, h * 0.92, 0);
  k.group.add(cloth);
  const s = new Shape();
  s.moveTo(0, 0);
  s.lineTo(h * 0.6, -h * 0.17);
  s.lineTo(0, -h * 0.34);
  s.closePath();
  // A flat cloth: drawn from both sides, no outline hull (a hull on a flat plane just turns it
  // dark)
  const flagMat = k.mat('#f5a623');
  flagMat.side = DoubleSide;
  k.mesh(new ShapeGeometry(s), flagMat, cloth).userData.noOutline = true;
  const edge = k.mesh(new ShapeGeometry(s), k.basic(INK), cloth, 0, 0, -0.004);
  edge.scale.setScalar(1.12);
  edge.userData.noOutline = true;
  k.mesh(new SphereGeometry(0.03, 8, 6), k.mat('#f5a623'), k.group, 0, h, 0);
  k.outline();
  return {
    group: k.group,
    update(p) {
      cloth.rotation.y = Math.sin(p.t * 9) * 0.35;
      cloth.scale.x = 1 + Math.sin(p.t * 9 + 1) * 0.06;
    },
    dispose: () => k.dispose(),
  };
}

function plane(): PropObject {
  const k = new Kit();
  const w = size('plane');
  const body = new Group();
  body.position.y = w * 0.2;
  k.group.add(body);
  const paper = k.mat('#fffdf6');
  // Side view: the sheet, then the dart (a long triangle with a keel)
  const dart = new Shape();
  dart.moveTo(w * 0.55, 0);
  dart.lineTo(-w * 0.5, w * 0.18);
  dart.lineTo(-w * 0.32, 0);
  dart.lineTo(-w * 0.5, -w * 0.08);
  dart.closePath();
  const wing = k.mesh(new ShapeGeometry(dart), paper, body);
  const keel = k.mesh(new ShapeGeometry(dart), k.mat('#e6dfce'), body);
  keel.rotation.y = Math.PI / 2;
  keel.scale.set(1, 0.7, 1);
  const sheet = k.mesh(new PlaneGeometry(w * 0.7, w * 0.5), paper, body);
  k.outline();
  return {
    group: k.group,
    update(p) {
      const fold = smooth(p.a);
      sheet.visible = fold < 0.55;
      sheet.scale.set(1 - fold * 0.3, 1 - fold * 0.4, 1);
      wing.visible = fold >= 0.4;
      keel.visible = fold >= 0.7;
      body.rotation.z = -p.rot * 0.0; // the world rotation is applied by the layer
    },
    dispose: () => k.dispose(),
  };
}

function block(): PropObject {
  const k = new Kit();
  const s = size('block');
  const mat = k.mat('#e8c547');
  k.mesh(new BoxGeometry(s, s, s), mat, k.group, 0, s / 2, 0);
  k.outline();
  let last: string | null = null;
  return {
    group: k.group,
    update(p) {
      const c = p.color ?? '#e8c547';
      if (c !== last) {
        last = c;
        mat.color.set(c);
      }
    },
    dispose: () => k.dispose(),
  };
}

function rod(): PropObject {
  const k = new Kit();
  const len = size('rod');
  const wood = k.mat('#a9794f');
  const r = new Group();
  // Held at the hands: the rod points forward and up from there.
  r.rotation.x = -0.9;
  k.group.add(r);
  k.mesh(new CylinderGeometry(0.012, 0.02, len, 8), wood, r, 0, len / 2 - 0.1, 0);
  k.mesh(new CylinderGeometry(0.035, 0.035, 0.04, 10), k.mat('#4a4a58'), r, 0.03, 0.05, 0);
  // The line and bobber
  const line = k.mesh(new CylinderGeometry(0.004, 0.004, 1, 4), k.basic('#fffdf6'), k.group);
  line.userData.noOutline = true;
  const bobber = k.mesh(new SphereGeometry(0.035, 10, 8), k.mat('#e5484d'), k.group);
  const bobberTop = k.mesh(
    new SphereGeometry(0.036, 10, 5, 0, Math.PI * 2, Math.PI * 0.55, Math.PI * 0.45),
    k.mat('#fffdf6'),
    bobber,
  );
  bobberTop.userData.noOutline = true;
  k.outline(r);
  const tip = { x: 0, y: len * 0.88, z: len * 0.55 };
  return {
    group: k.group,
    update(p) {
      // The line flies out to a bobber ahead of and below the tip.
      const reach = smooth(p.a);
      const bx = 0;
      const by = -0.5 + p.b * -0.05 - Math.max(0, Math.sin(p.t * 2.1)) * 0.015;
      const bz = 0.4 + reach * 1.45;
      const ex = tip.x + (bx - tip.x) * reach + 0;
      const ey = tip.y + (by - tip.y) * reach;
      const ez = tip.z + (bz - tip.z) * reach;
      line.visible = reach > 0.02;
      bobber.visible = reach > 0.02;
      const dx = ex - tip.x;
      const dy = ey - tip.y;
      const dz = ez - tip.z;
      const L = Math.hypot(dx, dy, dz) || 0.001;
      line.scale.y = L;
      line.position.set(tip.x + dx / 2, tip.y + dy / 2, tip.z + dz / 2);
      line.lookAt(ex, ey, ez);
      line.rotateX(Math.PI / 2);
      bobber.position.set(ex, ey + 0.02 - p.b * 0.04, ez);
    },
    dispose: () => k.dispose(),
  };
}

function mug(): PropObject {
  const k = new Kit();
  const s = size('mug');
  const body = k.mat('#fffdf6');
  k.mesh(new CylinderGeometry(s * 0.42, s * 0.36, s, 12), body, k.group, 0, s / 2, 0);
  const rim = k.mesh(
    new CylinderGeometry(s * 0.34, s * 0.34, 0.01, 12),
    k.mat('#7a4a2a'),
    k.group,
    0,
    s * 0.97,
    0,
  );
  rim.userData.noOutline = true;
  const handle = k.mesh(
    new TorusGeometry(s * 0.27, s * 0.07, 6, 10, Math.PI),
    body,
    k.group,
    s * 0.4,
    s * 0.52,
    0,
  );
  handle.rotation.z = -Math.PI / 2;
  const band = k.mesh(
    new CylinderGeometry(s * 0.43, s * 0.4, s * 0.28, 12),
    k.mat('#f08a5d'),
    k.group,
    0,
    s * 0.45,
    0,
  );
  let last: string | null = null;
  k.outline();
  return {
    group: k.group,
    update(p) {
      const c = p.color ?? '#f08a5d';
      if (c !== last) {
        last = c;
        (band.material as ReturnType<typeof toonMaterial>).color.set(c);
      }
    },
    dispose: () => k.dispose(),
  };
}

function book(): PropObject {
  const k = new Kit();
  const w = size('book');
  const cover = k.mat('#c2563a');
  const paper = k.mat('#fffdf6');
  // Held open and tilted toward the reader (the hands anchor faces forward)
  const open = new Group();
  open.rotation.x = -0.9;
  open.position.y = 0.04;
  k.group.add(open);
  k.mesh(new BoxGeometry(w * 0.5, 0.018, w * 0.72), cover, open, -w * 0.25, 0, 0);
  k.mesh(new BoxGeometry(w * 0.5, 0.018, w * 0.72), cover, open, w * 0.25, 0, 0);
  k.mesh(new BoxGeometry(w * 0.46, 0.022, w * 0.66), paper, open, -w * 0.25, 0.014, 0);
  k.mesh(new BoxGeometry(w * 0.46, 0.022, w * 0.66), paper, open, w * 0.25, 0.014, 0);
  const flip = new Group();
  flip.position.set(0, 0.026, 0);
  open.add(flip);
  k.mesh(new BoxGeometry(w * 0.45, 0.004, w * 0.64), paper, flip, w * 0.23, 0, 0);
  k.outline();
  return {
    group: k.group,
    update(p) {
      flip.rotation.z = Math.PI * smooth(p.a);
    },
    dispose: () => k.dispose(),
  };
}

function globe(): PropObject {
  const k = new Kit();
  const r = size('globe') * 0.42;
  const [c, g] = canvas(128, 64);
  g.fillStyle = '#5aa9e6';
  g.fillRect(0, 0, 128, 64);
  g.fillStyle = '#7cc9a2';
  for (const [x, y, w, h] of [
    [14, 14, 26, 20],
    [48, 10, 22, 26],
    [78, 22, 30, 18],
    [100, 8, 18, 12],
    [24, 44, 20, 12],
  ] as const) {
    g.beginPath();
    g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    g.fill();
  }
  const stand = k.mat('#a9794f');
  k.mesh(new CylinderGeometry(r * 0.6, r * 0.7, r * 0.15, 10), stand, k.group, 0, r * 0.075, 0);
  const ball = new Group();
  ball.position.y = r * 1.2;
  k.group.add(ball);
  const map = k.tex(c);
  const gm = toonMaterial('#ffffff', { unique: true, map });
  k.materials.push(gm);
  k.mesh(new SphereGeometry(r, 16, 12), gm, ball);
  const ring = k.mesh(
    new TorusGeometry(r * 1.12, 0.012, 6, 20, Math.PI),
    k.mat('#e8d7bf'),
    k.group,
    0,
    r * 1.2,
    0,
  );
  ring.rotation.z = Math.PI / 2;
  ring.rotation.y = 0.3;
  k.outline();
  return {
    group: k.group,
    update(p) {
      ball.rotation.y = p.b;
      ball.rotation.z = 0.4;
    },
    dispose: () => k.dispose(),
  };
}

function button(): PropObject {
  const k = new Kit();
  const h = size('button');
  const dark = k.mat('#4a4a58');
  k.mesh(new CylinderGeometry(h * 0.12, h * 0.16, h * 0.62, 12), dark, k.group, 0, h * 0.31, 0);
  k.mesh(new CylinderGeometry(h * 0.24, h * 0.25, h * 0.09, 16), dark, k.group, 0, h * 0.66, 0);
  const plunger = k.mesh(
    new CylinderGeometry(h * 0.16, h * 0.18, h * 0.1, 16),
    k.mat('#e5484d'),
    k.group,
    0,
    h * 0.76,
    0,
  );
  k.outline();
  return {
    group: k.group,
    update(p) {
      plunger.position.y = h * 0.76 - h * 0.07 * p.a;
    },
    dispose: () => k.dispose(),
  };
}

function folder(): PropObject {
  const k = new Kit();
  const s = size('folder');
  const body = k.mat('#f6b26b');
  const paper = k.mat('#fffdf6');
  // Upright, facing the camera: a manila folder in the user's accent colour.
  const g = new Group();
  g.rotation.x = -0.25;
  k.group.add(g);
  k.mesh(new BoxGeometry(s * 0.8, s, 0.03), body, g, 0, s * 0.5, 0);
  k.mesh(new BoxGeometry(s * 0.32, s * 0.12, 0.03), body, g, -s * 0.2, s * 1.04, 0);
  k.mesh(
    new BoxGeometry(s * 0.66, s * 0.82, 0.012),
    paper,
    g,
    0,
    s * 0.5,
    0.02,
  ).userData.noOutline = true;
  const stripe = k.mesh(
    new BoxGeometry(s * 0.7, s * 0.14, 0.036),
    k.mat('#fffdf6'),
    g,
    0,
    s * 0.34,
    0.001,
  );
  stripe.userData.noOutline = true;
  let last: string | null = null;
  k.outline();
  return {
    group: k.group,
    update(p) {
      const c = p.color ?? '#f6b26b';
      if (c !== last) {
        last = c;
        body.color.set(c);
      }
    },
    dispose: () => k.dispose(),
  };
}

function juggle(): PropObject {
  const k = new Kit();
  const r = size('juggle') / 2;
  const mat = k.mat('#f28b82');
  const body = k.mesh(new SphereGeometry(r, 12, 8), mat, k.group, 0, r, 0);
  k.outline();
  let last: string | null = null;
  return {
    group: k.group,
    update(p) {
      const c = p.color ?? '#f28b82';
      if (c !== last) {
        last = c;
        mat.color.set(c);
      }
      // A three-ball cascade in front of the chest: each ball is a third of a cycle apart.
      if (p.owner) {
        const ph = p.t * 5.2 + p.b * ((Math.PI * 2) / 3);
        body.position.set(Math.sin(ph) * 0.3, r + 0.1 + Math.abs(Math.cos(ph)) * 0.42, 0);
      } else body.position.set(0, r, 0);
    },
    dispose: () => k.dispose(),
  };
}

function thought(): PropObject {
  const k = new Kit();
  const [c, g] = canvas(128, 96);
  g.fillStyle = '#fffdf6';
  g.strokeStyle = INK;
  g.lineWidth = 5;
  g.beginPath();
  g.ellipse(64, 40, 52, 30, 0, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.beginPath();
  g.arc(30, 78, 9, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.beginPath();
  g.arc(16, 90, 5, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.fillStyle = '#fffdf6';
  g.fillRect(14, 30, 100, 24);
  const s = size('thought');
  const cloud = k.sprite(c, s * 1.5, s * 1.1);
  cloud.position.set(s * 0.45, s * 0.3, 0.2);
  k.group.add(cloud);
  const [dc, dg] = canvas(32, 32);
  dg.fillStyle = '#7a675a';
  dg.beginPath();
  dg.arc(16, 16, 13, 0, Math.PI * 2);
  dg.fill();
  const dots: Sprite[] = [];
  const dotTex = k.tex(dc);
  for (let i = 0; i < 3; i++) {
    const d = new Sprite(new SpriteMaterial({ map: dotTex, transparent: true, depthWrite: false }));
    k.materials.push(d.material);
    d.scale.setScalar(s * 0.17);
    d.position.set(s * 0.45 + (i - 1) * s * 0.3, s * 0.32, 0.25);
    k.group.add(d);
    dots.push(d);
  }
  return {
    group: k.group,
    update(p) {
      const bob = Math.sin(p.t * 2.2) * s * 0.04;
      cloud.position.y = s * 0.3 + bob;
      dots.forEach((d, i) => {
        const ph = (p.t * 1.8 - i * 0.45) % 2;
        d.scale.setScalar(
          s * 0.17 * (0.55 + 0.9 * Math.max(0, Math.sin(Math.min(1, ph) * Math.PI))),
        );
        d.position.y = s * 0.32 + bob;
      });
    },
    dispose: () => k.dispose(),
  };
}

function gear(): PropObject {
  const k = new Kit();
  const r = size('gear') * 0.5;
  const body = new Group();
  body.position.y = r * 0.3;
  k.group.add(body);
  const metal = k.mat('#9aa4b2');
  const ring = k.mesh(new TorusGeometry(r * 0.72, r * 0.2, 8, 16), metal, body);
  ring.userData.hasHub = true;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const tooth = k.mesh(
      new BoxGeometry(r * 0.3, r * 0.4, r * 0.34),
      metal,
      body,
      Math.cos(a) * r * 0.95,
      Math.sin(a) * r * 0.95,
      0,
    );
    tooth.rotation.z = a - Math.PI / 2;
  }
  k.mesh(new CylinderGeometry(r * 0.22, r * 0.22, r * 0.34, 8), k.mat('#f5c542'), body).rotation.x =
    Math.PI / 2;
  k.outline();
  return {
    group: k.group,
    update(p) {
      body.rotation.z = -p.t * 3.2;
    },
    dispose: () => k.dispose(),
  };
}

function hand(): PropObject {
  const k = new Kit();
  const icons = [0, 1, 2].map((shape) => {
    const [c, g] = canvas(96, 96);
    g.fillStyle = '#f3cba8';
    g.strokeStyle = INK;
    g.lineWidth = 6;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    const finger = (x: number, y: number, w: number, h: number, rot = 0) => {
      g.save();
      g.translate(x, y);
      g.rotate(rot);
      g.beginPath();
      g.roundRect(-w / 2, -h, w, h, w / 2);
      g.fill();
      g.stroke();
      g.restore();
    };
    if (shape === 0) {
      g.beginPath();
      g.roundRect(22, 28, 52, 46, 18);
      g.fill();
      g.stroke();
      for (const x of [34, 46, 58]) {
        g.beginPath();
        g.moveTo(x, 30);
        g.lineTo(x, 44);
        g.stroke();
      }
    } else if (shape === 1) {
      g.beginPath();
      g.roundRect(22, 44, 52, 38, 14);
      g.fill();
      g.stroke();
      for (const [x, h] of [
        [30, 34],
        [42, 42],
        [54, 40],
        [66, 32],
      ] as const)
        finger(x, 52, 11, h);
    } else {
      g.beginPath();
      g.roundRect(22, 52, 52, 30, 14);
      g.fill();
      g.stroke();
      finger(38, 56, 12, 40, -0.2);
      finger(56, 56, 12, 40, 0.2);
      g.beginPath();
      g.arc(34, 60, 7, 0, Math.PI * 2);
      g.arc(60, 60, 7, 0, Math.PI * 2);
      g.fill();
    }
    return c;
  });
  const s = size('hand');
  const sprites = icons.map((c) => {
    const sp = k.sprite(c, s * 1.2, s * 1.2);
    sp.position.y = s * 0.6;
    sp.visible = false;
    k.group.add(sp);
    return sp;
  });
  return {
    group: k.group,
    update(p) {
      sprites.forEach((sp, i) => (sp.visible = i === Math.round(p.b)));
      const bob = Math.sin(p.t * 8) * s * 0.03;
      for (const sp of sprites) sp.position.y = s * 0.6 + bob;
    },
    dispose: () => k.dispose(),
  };
}

function speech(): PropObject {
  const k = new Kit();
  const s = size('speech');
  const [c, g] = canvas(96, 64);
  g.fillStyle = '#fffdf6';
  g.strokeStyle = INK;
  g.lineWidth = 4;
  g.beginPath();
  g.roundRect(6, 6, 84, 40, 14);
  g.fill();
  g.stroke();
  g.beginPath();
  g.moveTo(26, 44);
  g.lineTo(18, 60);
  g.lineTo(40, 46);
  g.fill();
  g.strokeStyle = '#7a675a';
  g.lineWidth = 4;
  for (const y of [18, 28, 38]) {
    g.beginPath();
    g.moveTo(16, y);
    for (let x = 16; x <= 76; x += 6) g.lineTo(x, y + (((x / 6) | 0) % 2 === 0 ? -3 : 3));
    g.stroke();
  }
  const sp = k.sprite(c, s * 1.5, s);
  sp.position.set(s * 0.55, s * 0.5, 0.2);
  k.group.add(sp);
  return {
    group: k.group,
    update(p) {
      sp.position.y = s * 0.5 + Math.sin(p.t * 6) * s * 0.03;
      sp.scale.set(
        s * 1.5 * (1 + Math.sin(p.t * 9) * 0.02),
        s * (1 + Math.sin(p.t * 9 + 1) * 0.03),
        1,
      );
    },
    dispose: () => k.dispose(),
  };
}

const BUILDERS: Record<PropKind, () => PropObject> = {
  ball,
  net,
  laptop,
  flag,
  plane,
  block,
  rod,
  mug,
  book,
  globe,
  button,
  folder,
  juggle,
  thought,
  gear,
  hand,
  speech,
};

export function createPropObject(kind: PropKind): PropObject {
  return BUILDERS[kind]();
}

export interface AttachTransform {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  s: number;
}

const T = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1): AttachTransform => ({
  x,
  y,
  z,
  rx,
  ry,
  rz,
  s,
});

/** Defaults per slot, overridden per kind below */
const SLOT_DEFAULT: Record<AttachSlot, AttachTransform> = {
  handR: T(0, 0, 0.02),
  handL: T(0, 0, 0.02),
  hands: T(0, 0, 0),
  head: T(0, 0, 0),
  lap: T(0, 0, 0),
  back: T(),
  feet: T(),
};

const KIND_SLOT: Partial<Record<PropKind, Partial<Record<AttachSlot, AttachTransform>>>> = {
  mug: { handR: T(-0.01, -0.07, 0.04) },
  flag: { handR: T(0, -0.1, 0, 0, 0, 0.1) },
  laptop: { lap: T(0, -0.1, 0.07, 0, 0, 0, 0.82) },
  book: { hands: T(0, -0.02, 0.02) },
  folder: { hands: T(0, -0.06, 0.04) },
  plane: { hands: T(0, 0.03, 0.04) },
  rod: { hands: T(0, -0.05, 0.05) },
  juggle: { hands: T(0, 0.02, 0.06) },
  thought: { head: T(0.1, 0.0, 0) },
  gear: { head: T(0, 0.12, 0, 0, 0, 0, 1) },
  speech: { head: T(0.08, 0.02, 0) },
};

export function attachTransform(kind: PropKind, slot: AttachSlot): AttachTransform {
  return KIND_SLOT[kind]?.[slot] ?? SLOT_DEFAULT[slot];
}
