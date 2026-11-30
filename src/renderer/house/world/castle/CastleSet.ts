import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  Object3D,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import type { Blueprint } from '@shared/home/blueprint';
import { toonGradient } from '../../../office/scene/style/toon';
import { warmRamp } from '../warmRamp';
import { C, buildFixture, type Flame } from './CastleFixtures';
import {
  BEAM,
  castlePlan,
  freeTapestries,
  fixtureFloorY,
  type CastlePlan,
  type FlagPlan,
  type WallPiece,
} from './castlePlan';
import { chainRing, deckGeometry, railGeometry, railMatrix, surroundGeometry } from './gate';
import { PartList, frame } from './geo';
import { Moat } from './Moat';

export const GATE_SECONDS = 4.5;

export class GateState {
  open = 1;
  target = 1;
  // Nobody is on the bridge or under the arch.
  clear = true;
  toggle(): 'raising' | 'lowering' {
    this.target = this.target > 0.5 ? 0 : 1;
    return this.target === 0 ? 'raising' : 'lowering';
  }
  step(dt: number): boolean {
    if (this.open === this.target || this.waiting) return false;
    const d = dt / GATE_SECONDS;
    this.open =
      this.target > this.open
        ? Math.min(this.target, this.open + d)
        : Math.max(this.target, this.open - d);
    return true;
  }
  get moving(): boolean {
    return this.open !== this.target && !this.waiting;
  }
  get waiting(): boolean {
    return this.target < 0.5 && this.open >= 1 && !this.clear;
  }
  get solid(): boolean {
    return this.open < 0.999 || (this.target < 0.5 && !this.waiting);
  }
  /** The bridge's angle (0 down, pi/2 up), eased; the portcullis' lift fraction */
  get bridgeAngle(): number {
    const t = 1 - this.open;
    return (Math.PI / 2) * (t * t * (3 - 2 * t));
  }
  get portcullisUp(): number {
    const t = this.open;
    return t * t * (3 - 2 * t);
  }
}

interface FlagMesh {
  plan: FlagPlan;
  base: Float32Array;
  mesh: Mesh;
  phase: number;
}

interface LevelSet {
  level: number;
  root: Object3D;
  statics: Mesh | null;
  flames: InstancedMesh | null;
  flameList: Flame[];
}

const toon = (): MeshToonMaterial =>
  warmRamp(new MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() }));

export class CastleSet {
  readonly plan: CastlePlan;
  readonly gate = new GateState();
  private readonly levels = new Map<number, LevelSet>();
  private readonly mat = toon();
  private readonly clothMat = warmRamp(
    new MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient(), side: DoubleSide }),
  );
  private readonly ironMat = warmRamp(
    new MeshToonMaterial({ color: C.iron, gradientMap: toonGradient() }),
  );
  private readonly extras: Mesh[] = [];
  private readonly beams: Mesh[] = [];
  private beamsShown = false;
  private readonly flameMat = new MeshBasicMaterial({
    color: new Color(1.6, 0.85, 0.35),
    toneMapped: false,
  });
  private readonly flameGeo = new CylinderGeometry(0.0, 0.07, 0.24, 6, 1);
  private moat: Moat | null = null;
  private bridgePivot = new Group();
  private bridge: Mesh | null = null;
  private readonly rails: { side: -1 | 1; mesh: Mesh }[] = [];
  private readonly holders = new Set<string>();
  private chains: InstancedMesh | null = null;
  private portcullis: Mesh | null = null;
  private readonly flags: FlagMesh[] = [];
  private readonly banners: { mesh: Mesh; phase: number }[] = [];
  private clock = 0;
  private night = 0;

  constructor(
    readonly bp: Blueprint,
    private readonly houseGroup: Object3D,
    private readonly levelRoot: (level: number) => Object3D | null,
    // The placed furniture: a tapestry behind a bookcase or under a picture is not hung.
    items: Parameters<typeof freeTapestries>[1] = [],
  ) {
    const plan = castlePlan(bp);
    if (!plan) throw new Error('CastleSet needs the Castle blueprint');
    this.plan = { ...plan, tapestries: freeTapestries(plan.tapestries, items) };
    this.build();
  }

  private set(level: number): LevelSet | null {
    let s = this.levels.get(level);
    if (s) return s;
    const root = this.levelRoot(level);
    if (!root) return null;
    s = { level, root, statics: null, flames: null, flameList: [] };
    this.levels.set(level, s);
    return s;
  }

  private build(): void {
    const plan = this.plan;
    const parts = new Map<number, PartList>();
    const partsOf = (level: number): PartList => {
      let p = parts.get(level);
      if (!p) parts.set(level, (p = new PartList()));
      return p;
    };
    // fixtures
    for (const f of plan.fixtures) {
      const flames = buildFixture(partsOf(f.level), f, fixtureFloorY(this.bp, f));
      this.set(f.level)?.flameList.push(...flames);
    }
    // spires
    for (const s of plan.spires) {
      const p = partsOf(s.level);
      p.cyl(s.x, s.y + s.h / 2, s.z, s.r, 0.06, s.h, C.slate, 8, 0, Math.PI / 8, 0, true);
      p.cyl(s.x, s.y + 0.06, s.z, s.r + 0.08, s.r + 0.08, 0.12, C.slateD, 8, 0, Math.PI / 8);
      p.cyl(s.x, s.y - 0.3, s.z, s.r - 0.6, s.r - 0.25, 0.6, C.stoneD, 8, 0, Math.PI / 8);
      p.cyl(s.x, s.y + s.h + 0.1, s.z, 0.12, 0.12, 0.2, C.gold, 8);
    }
    // torches: an iron bracket, the stick, a basket; the flame is a shared instance
    for (const t of plan.torches) {
      const p = partsOf(t.level);
      const { fx, fz, ry } = frame(t.yaw);
      p.box(t.x - fx * 0.06, t.y - 0.1, t.z - fz * 0.06, 0.08, 0.26, 0.08, C.iron, ry);
      p.box(t.x, t.y - 0.25, t.z, 0.04, 0.04, 0.24, C.iron, ry, -0.3);
      p.cyl(
        t.x + fx * 0.06,
        t.y,
        t.z + fz * 0.06,
        0.03,
        0.035,
        0.45,
        C.oakD,
        6,
        0.25 * fz,
        0,
        -0.25 * fx,
      );
      p.cyl(t.x + fx * 0.11, t.y + 0.22, t.z + fz * 0.11, 0.05, 0.075, 0.12, C.iron, 8);
      this.set(t.level)?.flameList.push({
        x: t.x + fx * 0.11,
        y: t.y + 0.36,
        z: t.z + fz * 0.11,
        s: 1,
      });
    }
    // chandeliers: a rod to the ceiling, an iron ring, candles with flames
    for (const ch of plan.chandeliers) {
      const p = partsOf(ch.level);
      p.cyl(ch.x, (ch.ceilingY + ch.y) / 2, ch.z, 0.015, 0.015, ch.ceilingY - ch.y, C.iron, 4);
      p.torus(ch.x, ch.y, ch.z, ch.r, 0.03, C.iron, Math.PI / 2, 0, 18);
      p.torus(ch.x, ch.y + 0.08, ch.z, ch.r * 0.45, 0.02, C.gold, Math.PI / 2, 0, 12);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 4;
        p.box(ch.x, ch.y + 0.04, ch.z, ch.r * 2, 0.02, 0.02, C.iron, a);
      }
      const n = 10;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const x = ch.x + Math.cos(a) * ch.r;
        const z = ch.z + Math.sin(a) * ch.r;
        p.cyl(x, ch.y + 0.08, z, 0.022, 0.022, 0.16, C.candle, 5);
        this.set(ch.level)?.flameList.push({ x, y: ch.y + 0.2, z, s: 0.4 });
      }
    }
    // the winches that work the gate (E): two oak posts, a drum wound with chain, a crank
    for (const w of plan.winches) {
      const p = partsOf(w.level);
      for (const s of [-1, 1]) p.box(w.x + s * 0.28, w.y + 0.45, w.z, 0.1, 0.9, 0.14, C.oakD);
      p.cyl(w.x, w.y + 0.72, w.z, 0.16, 0.16, 0.5, C.oak, 10, 0, 0, Math.PI / 2);
      p.cyl(w.x, w.y + 0.72, w.z, 0.175, 0.175, 0.3, C.iron, 10, 0, 0, Math.PI / 2);
      p.box(w.x + 0.36, w.y + 0.62, w.z, 0.04, 0.24, 0.04, C.iron);
      p.box(w.x + 0.42, w.y + 0.52, w.z, 0.14, 0.04, 0.04, C.oakD);
    }
    // tapestries: a cloth in the room's colour with a gold border and a shield, on a rod
    for (const t of plan.tapestries) this.wallCloth(partsOf(t.level), t, true);
    // the merged statics, per level
    for (const [level, p] of parts) {
      const s = this.set(level);
      const geo = p.merge();
      if (!s || !geo) continue;
      geo.computeBoundingSphere();
      const mesh = new Mesh(geo, this.mat);
      mesh.name = `castle-L${level}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      s.root.add(mesh);
      s.statics = mesh;
    }
    // the ceiling beams, per level, in their own mesh
    const beamParts = new Map<number, PartList>();
    for (const b of plan.beams) {
      let p = beamParts.get(b.level);
      if (!p) beamParts.set(b.level, (p = new PartList()));
      p.box(b.x, b.y, b.z, b.sx, BEAM.depth, b.sz, C.oakD);
    }
    for (const [level, p] of beamParts) {
      const s = this.set(level);
      const geo = p.merge();
      if (!s || !geo) continue;
      geo.computeBoundingSphere();
      const mesh = new Mesh(geo, this.mat);
      mesh.name = `castle-beams-L${level}`;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.visible = this.beamsShown;
      s.root.add(mesh);
      this.beams.push(mesh);
      this.extras.push(mesh);
    }
    // the flames, per level
    for (const s of this.levels.values()) {
      if (s.flameList.length === 0) continue;
      const im = new InstancedMesh(this.flameGeo, this.flameMat, s.flameList.length);
      im.name = `castle-flames-L${s.level}`;
      im.frustumCulled = false;
      s.root.add(im);
      s.flames = im;
    }
    this.layFlames();
    // the flags (one mesh each: their vertices move) and the banners on the gatehouse
    for (const f of plan.flags) this.addFlag(f);
    for (const b of plan.banners) this.addBanner(b);
    // the moat, the bridge, its chains, the portcullis (the lot frame: they belong to the ground
    // floor's outside)
    this.moat = new Moat(plan.moat, [plan.bridge.x0, plan.bridge.x1]);
    this.houseGroup.add(this.moat.group);
    this.buildGate();
  }

  private wallCloth(p: PartList, t: WallPiece, rod: boolean): void {
    const { fx, fz, rx, rz } = frame(t.yaw);
    const o = (u: number, y: number, d = 0): [number, number, number] => [
      t.x + rx * u + fx * d,
      t.y + y,
      t.z + rz * u + fz * d,
    ];
    const w = t.w / 2;
    const quad = (u0: number, y0: number, u1: number, y1: number, color: string, d: number): void =>
      p.quad(o(u0, y0, d), o(u1, y0, d), o(u1, y1, d), o(u0, y1, d), color, true);
    quad(-w, 0, w, t.h, t.color, 0);
    quad(-w, 0, w, 0.08, C.gold, 0.004);
    quad(-w, t.h - 0.08, w, t.h, C.gold, 0.004);
    quad(-w, 0.08, -w + 0.07, t.h - 0.08, C.gold, 0.004);
    quad(w - 0.07, 0.08, w, t.h - 0.08, C.gold, 0.004);
    // the shield
    const sw = Math.min(0.42 * t.w, 0.7);
    const sy = t.h * 0.5;
    p.quad(
      o(-sw / 2, sy + sw * 0.6, 0.008),
      o(sw / 2, sy + sw * 0.6, 0.008),
      o(sw / 2, sy, 0.008),
      o(-sw / 2, sy, 0.008),
      C.white,
      true,
    );
    p.quad(
      o(-sw / 2, sy, 0.008),
      o(sw / 2, sy, 0.008),
      o(0, sy - sw * 0.55, 0.008),
      o(0, sy - sw * 0.55, 0.008),
      C.white,
      true,
    );
    p.quad(
      o(-sw / 2, sy + 0.05, 0.012),
      o(0, sy + sw * 0.35, 0.012),
      o(0, sy + sw * 0.2, 0.012),
      o(-sw / 2, sy - 0.1, 0.012),
      C.gold,
      true,
    );
    p.quad(
      o(0, sy + sw * 0.35, 0.012),
      o(sw / 2, sy + 0.05, 0.012),
      o(sw / 2, sy - 0.1, 0.012),
      o(0, sy + sw * 0.2, 0.012),
      C.gold,
      true,
    );
    if (rod) {
      const [x, y, z] = o(0, t.h + 0.04, 0.02);
      p.cyl(x, y, z, 0.025, 0.025, t.w + 0.3, C.iron, 6, 0, (t.yaw * Math.PI) / 180, Math.PI / 2);
    }
  }

  private addFlag(f: FlagPlan): void {
    const s = this.set(f.level);
    if (!s) return;
    const p = new PartList();
    p.cyl(f.x, f.y + f.h / 2, f.z, 0.05, 0.035, f.h, C.oakD, 6);
    p.cyl(f.x, f.y + f.h + 0.06, f.z, 0.07, 0.07, 0.1, C.gold, 8);
    const pole = new Mesh(p.merge() ?? new BufferGeometry(), this.mat);
    pole.castShadow = true;
    pole.matrixAutoUpdate = false;
    s.root.add(pole);
    this.extras.push(pole);
    // the cloth: a grid hung off the pole's top, running along +x in its own frame (it turns with
    // the wind)
    const nx = 8;
    const ny = 4;
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const main = new Color(f.color);
    const gold = new Color(C.gold);
    for (let j = 0; j <= ny; j++)
      for (let i = 0; i <= nx; i++) {
        pos.push((i / nx) * f.w, -(j / ny) * f.fh, 0);
        const c = j === Math.round(ny / 2) || i === nx ? gold : main;
        col.push(c.r, c.g, c.b);
      }
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i;
        idx.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
      }
    const g = new BufferGeometry();
    const base = new Float32Array(pos);
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const mesh = new Mesh(g, this.clothMat);
    mesh.position.set(f.x, f.y + f.h - 0.05, f.z);
    mesh.rotation.y = -0.6; // the prevailing wind, from the street side
    mesh.castShadow = true;
    mesh.name = 'castle-flag';
    s.root.add(mesh);
    this.flags.push({ plan: f, base, mesh, phase: f.x * 0.7 + f.z * 0.3 });
  }

  private addBanner(b: WallPiece): void {
    const s = this.set(b.level);
    if (!s) return;
    const p = new PartList();
    // in the banner's own frame: the top rod at y = 0, the cloth hanging down to -h, facing +z
    this.wallCloth(p, { ...b, x: 0, z: 0, y: -b.h, yaw: 0 }, true);
    const mesh = new Mesh(p.merge() ?? new BufferGeometry(), this.clothMat);
    mesh.position.set(b.x, b.y, b.z);
    mesh.rotation.y = (b.yaw * Math.PI) / 180;
    mesh.name = 'castle-banner';
    s.root.add(mesh);
    this.banners.push({ mesh, phase: b.x });
  }

  private buildGate(): void {
    const b = this.plan.bridge;
    const deck = new Mesh(deckGeometry(b), this.mat);
    deck.castShadow = true;
    deck.receiveShadow = true;
    deck.name = 'castle-drawbridge';
    this.bridgePivot.position.set((b.x0 + b.x1) / 2, b.y, b.zHinge);
    this.bridgePivot.add(deck);
    this.bridge = deck;
    const railGeo = railGeometry(b);
    for (const side of [-1, 1] as const) {
      const rail = new Mesh(railGeo, this.mat);
      rail.name = `castle-bridge-rail-${side < 0 ? 'w' : 'e'}`;
      rail.castShadow = true;
      rail.receiveShadow = true;
      rail.matrixAutoUpdate = false;
      this.bridgePivot.add(rail);
      this.rails.push({ side, mesh: rail });
    }
    // the fixed parts: the stone surround the raised deck stands in, the piers on the street bank
    const q = new PartList();
    q.add(surroundGeometry(b), new Matrix4());
    for (const s of [-1, 1]) {
      const x = s < 0 ? b.x0 - 0.25 : b.x1 + 0.25;
      q.box(x, b.y + 0.4, b.zOuter - 0.25, 0.5, 1.3, 0.5, C.stone);
      q.box(x, b.y + 1.1, b.zOuter - 0.25, 0.6, 0.12, 0.6, C.stoneL);
    }
    const fixed = new Mesh(q.merge() ?? new BufferGeometry(), this.mat);
    fixed.receiveShadow = true;
    fixed.castShadow = true;
    fixed.matrixAutoUpdate = false;
    const ground = this.set(0)?.root ?? this.houseGroup;
    ground.add(this.bridgePivot, fixed);
    this.extras.push(fixed);
    // the chains: links from the deck's far corners to the rollers in the surround's head
    const link = new SphereGeometry(0.045, 6, 4);
    link.scale(1, 1, 1.9);
    this.chains = new InstancedMesh(link, this.ironMat, 2 * CHAIN_LINKS);
    this.chains.frustumCulled = false;
    this.chains.name = 'castle-chains';
    ground.add(this.chains);
    // the portcullis: oak bars with iron points, in the gate wall's facade layer
    const pc = this.plan.portcullis;
    const g = new PartList();
    const bw = pc.x1 - pc.x0;
    const nb = Math.round(bw / 0.22);
    for (let i = 0; i <= nb; i++) {
      const x = pc.x0 + (i * bw) / nb;
      g.box(x, (pc.y0 + pc.y1) / 2 + 0.06, pc.z, 0.06, pc.y1 - pc.y0 - 0.12, 0.05, C.oakD);
      g.cyl(x, pc.y0 + 0.02, pc.z, 0.0, 0.035, 0.14, C.iron, 4, Math.PI, 0, 0);
    }
    for (let k = 1; k <= 5; k++) {
      const y = pc.y0 + ((pc.y1 - pc.y0) * k) / 6;
      g.box((pc.x0 + pc.x1) / 2, y, pc.z, bw, 0.06, 0.055, C.oakD);
    }
    this.portcullis = new Mesh(g.merge() ?? new BufferGeometry(), this.mat);
    this.portcullis.name = 'castle-portcullis';
    this.portcullis.castShadow = true;
    ground.add(this.portcullis);
    this.applyGate();
  }

  private layFlames(): void {
    const m = new Matrix4();
    const q = new Quaternion();
    const v = new Vector3();
    const sc = new Vector3();
    const glow = 0.85 + 0.35 * this.night;
    for (const s of this.levels.values()) {
      if (!s.flames) continue;
      s.flameList.forEach((f, i) => {
        const flick =
          0.82 + 0.18 * Math.sin(this.clock * 9 + i * 1.7) * Math.sin(this.clock * 5.3 + i);
        v.set(f.x, f.y, f.z);
        sc.set(f.s * glow, f.s * flick * glow, f.s * glow);
        m.compose(v, q, sc);
        s.flames!.setMatrixAt(i, m);
      });
      s.flames.instanceMatrix.needsUpdate = true;
    }
  }

  private applyGate(): void {
    const b = this.plan.bridge;
    this.bridgePivot.rotation.x = this.gate.bridgeAngle;
    for (const r of this.rails) r.mesh.matrix.copy(railMatrix(b, r.side, this.gate.bridgeAngle));
    this.bridgePivot.updateMatrixWorld(true);
    if (this.portcullis) {
      this.portcullis.position.y = this.plan.portcullis.lift * this.gate.portcullisUp;
      this.portcullis.updateMatrix();
    }
    if (!this.chains) return;
    const m = new Matrix4();
    const hidden = new Matrix4().makeScale(0, 0, 0);
    const q = new Quaternion();
    const one = new Vector3(1, 1, 1);
    const fwd = new Vector3(0, 0, 1);
    const a = this.gate.bridgeAngle;
    b.anchors.forEach((anc, c) => {
      const end = chainRing(b, c === 0 ? -1 : 1, a);
      const top = new Vector3(anc.x, anc.y, anc.z);
      const dir = top.clone().sub(end);
      const len = dir.length();
      dir.normalize();
      q.setFromUnitVectors(fwd, dir);
      // (the links keep their size: what is hauled in is wound up inside the wall)
      const links = Math.min(CHAIN_LINKS, Math.max(1, Math.round(len / LINK_PITCH)));
      for (let i = 0; i < CHAIN_LINKS; i++) {
        if (i >= links) {
          this.chains!.setMatrixAt(c * CHAIN_LINKS + i, hidden);
          continue;
        }
        const t = (i + 0.5) / links;
        // a little sag when it is slack (the bridge down)
        const sag = Math.sin(t * Math.PI) * 0.18 * (1 - a / (Math.PI / 2));
        const p = end.clone().addScaledVector(dir, len * t);
        p.y -= sag;
        const twist = new Quaternion().setFromAxisAngle(dir, i % 2 ? Math.PI / 2 : 0);
        m.compose(p, twist.multiply(q), one);
        this.chains!.setMatrixAt(c * CHAIN_LINKS + i, m);
      }
    });
    this.chains.instanceMatrix.needsUpdate = true;
  }

  /** `who` has somebody on the bridge or under the arch (the player, the agents) */
  hold(who: string, on: boolean): void {
    if (on) this.holders.add(who);
    else this.holders.delete(who);
    this.gate.clear = this.holders.size === 0;
  }

  // Is this spot (lot metres) on the bridge, on the ground it comes down on, or under the
  // portcullis?
  inGate(x: number, z: number, margin = 0.35): boolean {
    const b = this.plan.bridge;
    return (
      x > b.x0 - margin &&
      x < b.x1 + margin &&
      z > b.zOuter - margin &&
      z < this.plan.portcullis.z + 0.05 + margin
    );
  }

  stops(x: number, z: number, yaw: number): boolean {
    if (this.gate.open === 1 && this.gate.target === 1) return false;
    return !this.inGate(x, z) && this.inGate(x + Math.sin(yaw) * 0.5, z + Math.cos(yaw) * 0.5);
  }

  /** E at a winch: reverse the gate; returns what it does now (for the sound and the prompt) */
  toggleGate(): 'raising' | 'lowering' {
    return this.gate.toggle();
  }

  /** Advance the flames, the flags, the banners, the water and the gate */
  update(dt: number): boolean {
    this.clock += dt;
    this.layFlames();
    this.moat?.update(dt);
    for (const f of this.flags) {
      const attr = f.mesh.geometry.getAttribute('position') as BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        const x = f.base[i] ?? 0;
        const y = f.base[i + 1] ?? 0;
        const k = x / f.plan.w;
        arr[i] = x * (1 - 0.06 * k);
        arr[i + 1] = y - k * k * 0.12;
        arr[i + 2] =
          Math.sin(this.clock * 3.1 + f.phase - x * 2.6) * 0.16 * k +
          Math.sin(this.clock * 5.3 - x * 4 + y * 3) * 0.04 * k;
      }
      attr.needsUpdate = true;
      f.mesh.rotation.y = -0.6 + Math.sin(this.clock * 0.23 + f.phase) * 0.25;
    }
    for (const b of this.banners) b.mesh.rotation.z = Math.sin(this.clock * 0.9 + b.phase) * 0.012;
    const moving = this.gate.step(dt);
    if (moving) this.applyGate();
    return moving;
  }

  setNight(night: number): void {
    this.night = night;
    this.moat?.setNight(night);
    this.flameMat.color.setRGB(1.25 + 0.75 * night, 0.68 + 0.3 * night, 0.28 + 0.1 * night);
  }

  staticsOf(level: number): Mesh | null {
    return this.levels.get(level)?.statics ?? null;
  }

  // draw the ceiling beams (walking indoors) or not (the overview's cut-down walls).
  setBeams(shown: boolean): void {
    this.beamsShown = shown;
    for (const m of this.beams) m.visible = shown;
  }

  dispose(): void {
    this.beams.length = 0;
    for (const s of this.levels.values()) {
      s.statics?.geometry.dispose();
      s.statics?.removeFromParent();
      s.flames?.dispose();
      s.flames?.removeFromParent();
    }
    this.levels.clear();
    for (const f of this.flags) {
      f.mesh.geometry.dispose();
      f.mesh.removeFromParent();
    }
    for (const b of this.banners) {
      b.mesh.geometry.dispose();
      b.mesh.removeFromParent();
    }
    this.bridge?.geometry.dispose();
    this.rails[0]?.mesh.geometry.dispose();
    this.rails.length = 0;
    this.chains?.geometry.dispose();
    this.chains?.dispose();
    this.chains?.removeFromParent();
    this.portcullis?.geometry.dispose();
    this.portcullis?.removeFromParent();
    this.bridgePivot.removeFromParent();
    for (const m of this.extras) {
      m.geometry.dispose();
      m.removeFromParent();
    }
    this.extras.length = 0;
    this.moat?.dispose();
    this.ironMat.dispose();
    this.mat.dispose();
    this.clothMat.dispose();
    this.flameMat.dispose();
    this.flameGeo.dispose();
  }
}

const CHAIN_LINKS = 32;
/** metres from one link to the next */
const LINK_PITCH = 0.15;
