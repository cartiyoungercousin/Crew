import {
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  Object3D,
  PlaneGeometry,
  Points,
  PointsMaterial,
  AdditiveBlending,
  SphereGeometry,
  Vector3,
  type Scene,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seeded } from '@shared/house/neighborhood';
import { seasonOf, type Season } from '../../office/scene/backdrop/motion';
import { mixHex } from '../../office/scene/style/timeOfDay';
import { toonGradient } from '../../office/scene/style/toon';
import { skyFor } from '../player/skyPalette';
import { TERRAIN_Y } from './moduleIndex';
import { warmRamp } from './warmRamp';
import {
  OUTDOOR_CENTER,
  SEASON_LOOKS,
  dayAmount,
  driftMotion,
  insideAny,
  nightAmount,
  outdoorsPlan,
  type OutdoorsPlan,
  type IndoorBox,
} from './outdoorsPlan';

const GROUND = TERRAIN_Y - 0.3;
const HIDDEN_Y = -500;
const BIRDS = 14;
const BUTTERFLIES = 10;
const FIREFLIES = 48;
const MAX_DRIFT = 110;
const DRIFT_BOX = { x: 34, y: 14, z: 34 };
const FIREFLY_BOX = { x: 44, z: 44 };
const GARDENS: readonly { x: number; z: number }[] = [
  { x: 9, z: 9 },
  { x: 30, z: 10 },
  { x: 48, z: 9.5 },
  { x: 14, z: -10 },
  { x: 36, z: -9 },
];
const BUTTERFLY_COLORS = ['#F6C453', '#F28B82', '#9CC8E8', '#FFFFFF', '#C7A3E0'];

function toon(color: string): MeshToonMaterial {
  return warmRamp(new MeshToonMaterial({ color: new Color(color), gradientMap: toonGradient() }));
}

// A bird or a butterfly: two triangles meeting at the body, tips raised; scaling y flaps it.
function wingsGeometry(span: number, chord: number): BufferGeometry {
  const s = span / 2;
  const c = chord / 2;
  const v = new Float32Array([
    // left wing
    0,
    0,
    -c,
    -s,
    0.35 * s,
    0,
    0,
    0,
    c,
    // right wing
    0,
    0,
    -c,
    0,
    0,
    c,
    s,
    0.35 * s,
    0,
  ]);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

export class Outdoors {
  readonly group = new Group();
  private override: Season | null = null;

  // Dev and screenshots: this season whatever the date (null = the real one). Applies on the next
  // frame.
  get seasonOverride(): Season | null {
    return this.override;
  }

  set seasonOverride(season: Season | null) {
    this.override = season;
    this.seasonClock = 0;
  }

  private readonly plan: OutdoorsPlan = outdoorsPlan();
  private readonly hillMats: [MeshToonMaterial, MeshToonMaterial];
  private readonly roundTrees: InstancedMesh;
  private readonly coneTrees: InstancedMesh;
  private readonly trunks: InstancedMesh;
  private readonly clouds: InstancedMesh;
  private readonly cloudMat = new MeshBasicMaterial({
    color: '#FFFFFF',
    fog: false,
    transparent: true,
    opacity: 0.94,
  });
  private readonly birds: InstancedMesh;
  private readonly butterflies: InstancedMesh;
  private readonly drifters: InstancedMesh;
  private readonly fireflies: Points;
  private readonly fireflyMat: PointsMaterial;
  private readonly owned: { dispose(): void }[] = [];
  private readonly tmp = new Object3D();
  private readonly color = new Color();
  private readonly driftSeeds: Float32Array;
  private readonly flySeeds: Float32Array;
  private season: Season | null = null;
  private seasonClock = 0;
  private lastSkyKey = '';
  private t = 0;
  private on = false;
  private driftCount = 0;
  private driftKind: 'petal' | 'seed' | 'leaf' | 'snow' | null = null;

  constructor(private readonly scene: Scene) {
    this.group.name = 'Outdoors';
    const rand = seeded('crew-house-life');
    // ---- hills: two merged rings, one colour each
    this.hillMats = [toon('#9FCB8C'), toon('#A7C7B0')];
    for (const layer of [0, 1] as const) {
      const parts: BufferGeometry[] = [];
      for (const h of this.plan.hills.filter((x) => x.layer === layer)) {
        const g = new SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
        g.scale(h.rx, h.h, h.rz);
        g.translate(h.x, GROUND - 1, h.z);
        g.deleteAttribute('uv');
        parts.push(g);
      }
      const merged = mergeGeometries(parts, false);
      for (const p of parts) p.dispose();
      if (merged) {
        const mesh = new Mesh(merged, this.hillMats[layer]);
        mesh.name = `Hills${layer}`;
        mesh.userData.noAO = true;
        this.group.add(mesh);
        this.owned.push(merged);
      }
    }
    this.owned.push(...this.hillMats);
    // ---- the tree line: instanced canopies (coloured per tree) and trunks
    const rounds = this.plan.trees.filter((t) => t.kind === 'round');
    const cones = this.plan.trees.filter((t) => t.kind === 'cone');
    const roundGeo = new IcosahedronGeometry(1, 1);
    const coneGeo = new ConeGeometry(1, 1, 7);
    const trunkGeo = new CylinderGeometry(0.5, 0.65, 1, 6);
    const canopyMat = toon('#FFFFFF');
    const trunkMat = toon('#8A6A4E');
    this.owned.push(roundGeo, coneGeo, trunkGeo, canopyMat, trunkMat);
    this.roundTrees = new InstancedMesh(roundGeo, canopyMat, rounds.length);
    this.coneTrees = new InstancedMesh(coneGeo, canopyMat, cones.length);
    this.trunks = new InstancedMesh(trunkGeo, trunkMat, this.plan.trees.length);
    rounds.forEach((t, i) => {
      const r = t.h * 0.34;
      this.tmp.position.set(t.x, GROUND + t.h * 0.62, t.z);
      this.tmp.scale.set(r, r * 0.92, r);
      this.tmp.rotation.set(0, t.shade * 6, 0);
      this.tmp.updateMatrix();
      this.roundTrees.setMatrixAt(i, this.tmp.matrix);
    });
    cones.forEach((t, i) => {
      this.tmp.position.set(t.x, GROUND + t.h * 0.58, t.z);
      this.tmp.scale.set(t.h * 0.24, t.h * 0.8, t.h * 0.24);
      this.tmp.rotation.set(0, 0, 0);
      this.tmp.updateMatrix();
      this.coneTrees.setMatrixAt(i, this.tmp.matrix);
    });
    this.plan.trees.forEach((t, i) => {
      const h = t.kind === 'cone' ? t.h * 0.22 : t.h * 0.36;
      this.tmp.position.set(t.x, GROUND + h / 2, t.z);
      this.tmp.scale.set(t.h * 0.05, h, t.h * 0.05);
      this.tmp.rotation.set(0, 0, 0);
      this.tmp.updateMatrix();
      this.trunks.setMatrixAt(i, this.tmp.matrix);
    });
    for (const mesh of [this.roundTrees, this.coneTrees, this.trunks]) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.userData.noAO = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
    // ---- clouds: five puffs merged into one cloud, instanced
    const puffs: BufferGeometry[] = [];
    for (const [x, y, z, s] of [
      [0, 0, 0, 1],
      [1.1, -0.15, 0.2, 0.8],
      [-1.15, -0.2, -0.1, 0.75],
      [0.4, 0.35, -0.3, 0.7],
      [-0.5, 0.25, 0.35, 0.62],
    ] as const) {
      const g = new IcosahedronGeometry(1, 1);
      g.scale(s * 1.2, s * 0.6, s);
      g.translate(x, y, z);
      g.deleteAttribute('uv');
      puffs.push(g);
    }
    const cloudGeo = mergeGeometries(puffs, false) ?? new IcosahedronGeometry(1, 1);
    for (const p of puffs) p.dispose();
    this.owned.push(cloudGeo, this.cloudMat);
    this.clouds = new InstancedMesh(cloudGeo, this.cloudMat, this.plan.clouds.length);
    this.clouds.frustumCulled = false;
    this.clouds.renderOrder = -1;
    this.placeClouds(0);
    this.group.add(this.clouds);
    // ---- birds and butterflies: flapping wing pairs
    const birdGeo = wingsGeometry(0.9, 0.32);
    const birdMat = new MeshBasicMaterial({ color: '#3E3A44', side: DoubleSide });
    this.owned.push(birdGeo, birdMat);
    this.birds = new InstancedMesh(birdGeo, birdMat, BIRDS);
    this.birds.frustumCulled = false;
    this.group.add(this.birds);
    const flyGeo = wingsGeometry(0.16, 0.12);
    const flyMat = new MeshBasicMaterial({ color: '#FFFFFF', side: DoubleSide });
    this.owned.push(flyGeo, flyMat);
    this.butterflies = new InstancedMesh(flyGeo, flyMat, BUTTERFLIES);
    this.butterflies.frustumCulled = false;
    for (let i = 0; i < BUTTERFLIES; i++)
      this.butterflies.setColorAt(
        i,
        this.color.set(BUTTERFLY_COLORS[i % BUTTERFLY_COLORS.length] as string),
      );
    this.group.add(this.butterflies);
    this.flySeeds = new Float32Array((BIRDS + BUTTERFLIES) * 4).map(() => rand());
    // ---- drifters: small quads tumbling down round the camera
    const driftGeo = new PlaneGeometry(0.11, 0.08);
    const driftMat = new MeshBasicMaterial({
      color: '#FFFFFF',
      side: DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    this.owned.push(driftGeo, driftMat);
    this.drifters = new InstancedMesh(driftGeo, driftMat, MAX_DRIFT);
    this.drifters.frustumCulled = false;
    this.drifters.count = 0;
    this.group.add(this.drifters);
    this.driftSeeds = new Float32Array(MAX_DRIFT * 5).map(() => rand());
    // ---- fireflies: soft additive points
    const fireGeo = new BufferGeometry();
    fireGeo.setAttribute('position', new BufferAttribute(new Float32Array(FIREFLIES * 3), 3));
    this.fireflyMat = new PointsMaterial({
      color: '#FFE38A',
      size: 0.16,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this.owned.push(fireGeo, this.fireflyMat);
    this.fireflies = new Points(fireGeo, this.fireflyMat);
    this.fireflies.frustumCulled = false;
    this.group.add(this.fireflies);
    this.group.visible = false;
  }

  setEnabled(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    if (on) this.scene.add(this.group);
    else this.group.removeFromParent();
    this.group.visible = on;
  }

  get enabled(): boolean {
    return this.on;
  }

  currentSeason(): Season {
    return this.override ?? seasonOf(new Date());
  }

  update(dt: number, hour: number, night: number, camera: Vector3, reduced: boolean): void {
    if (!this.on) return;
    this.t += reduced ? 0 : dt;
    this.seasonClock -= dt;
    if (this.seasonClock <= 0 || this.season === null) {
      this.seasonClock = 60;
      this.applySeason(this.currentSeason());
    }
    const look = SEASON_LOOKS[this.season ?? 'summer'];
    const skyKey = (Math.round(hour * 10) / 10).toString();
    if (skyKey !== this.lastSkyKey) {
      this.lastSkyKey = skyKey;
      const sky = skyFor(hour);
      const lit = mixHex('#FFFFFF', sky.horizon, 0.35);
      this.cloudMat.color.set(mixHex(lit, '#39406A', sky.night * 0.88));
      this.cloudMat.opacity = 0.94 - sky.night * 0.3;
    }
    if (!reduced) this.placeClouds(this.t);
    const day = dayAmount(night);
    const dark = nightAmount(night);
    this.updateBirds(reduced ? 0 : day);
    this.updateButterflies(reduced ? 0 : day * look.butterflies);
    this.updateDrift(reduced ? 0 : 1, camera);
    this.updateFireflies(reduced ? 0 : dark * look.fireflies, camera);
  }

  indoor: readonly IndoorBox[] = [];

  // Told when the season changes (the world frosts its lawn in winter).
  onSeason: ((season: Season) => void) | null = null;

  private applySeason(season: Season): void {
    if (season === this.season) return;
    this.season = season;
    this.onSeason?.(season);
    const look = SEASON_LOOKS[season];
    this.hillMats[0].color.set(look.hills[0]);
    this.hillMats[1].color.set(look.hills[1]);
    const rounds = this.plan.trees.filter((t) => t.kind === 'round');
    const cones = this.plan.trees.filter((t) => t.kind === 'cone');
    rounds.forEach((t, i) =>
      this.roundTrees.setColorAt(
        i,
        this.color.set(look.round[Math.floor(t.shade * look.round.length)] as string),
      ),
    );
    cones.forEach((t, i) =>
      this.coneTrees.setColorAt(
        i,
        this.color.set(look.cone[Math.floor(t.shade * look.cone.length)] as string),
      ),
    );
    if (this.roundTrees.instanceColor) this.roundTrees.instanceColor.needsUpdate = true;
    if (this.coneTrees.instanceColor) this.coneTrees.instanceColor.needsUpdate = true;
    const drift = look.drift;
    this.driftKind = drift?.kind ?? null;
    this.driftCount = drift ? Math.min(MAX_DRIFT, drift.count) : 0;
    if (drift)
      for (let i = 0; i < this.driftCount; i++)
        this.drifters.setColorAt(
          i,
          this.color.set(drift.colors[i % drift.colors.length] as string),
        );
    if (this.drifters.instanceColor) this.drifters.instanceColor.needsUpdate = true;
  }

  private placeClouds(t: number): void {
    const span = 900;
    this.plan.clouds.forEach((c, i) => {
      const along =
        ((((c.x - OUTDOOR_CENTER.x + c.speed * t + span / 2) % span) + span) % span) - span / 2;
      this.tmp.position.set(OUTDOOR_CENTER.x + along, c.y, c.z);
      this.tmp.scale.setScalar(c.scale);
      this.tmp.rotation.set(0, i * 1.3, 0);
      this.tmp.updateMatrix();
      this.clouds.setMatrixAt(i, this.tmp.matrix);
    });
    this.clouds.instanceMatrix.needsUpdate = true;
  }

  private updateBirds(amount: number): void {
    const n = amount > 0.05 ? BIRDS : 0;
    this.birds.count = n;
    if (n === 0) return;
    const t = this.t;
    for (let i = 0; i < n; i++) {
      const s = this.flySeeds.subarray(i * 4, i * 4 + 4);
      const flock = i < BIRDS / 2 ? 0 : 1;
      // two flocks wheel slowly over the street, each bird a little off the flock's circle
      const cx = flock === 0 ? 40 : 110;
      const cz = flock === 0 ? 10 : -14;
      const r = 34 + (s[0] as number) * 10;
      const w = (flock === 0 ? 0.09 : -0.075) * (0.9 + (s[1] as number) * 0.2);
      const a = t * w + (s[2] as number) * 0.9;
      const y = 30 + (s[3] as number) * 10 + Math.sin(t * 0.4 + i) * 1.5;
      this.tmp.position.set(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r);
      // face along the circle
      this.tmp.rotation.set(0, -a + (w > 0 ? 0 : Math.PI), 0);
      const flap = Math.sin(t * (7 + (s[1] as number) * 2) + i * 1.7);
      this.tmp.scale.set(1.4, flap * 1.4, 1.4);
      this.tmp.updateMatrix();
      this.birds.setMatrixAt(i, this.tmp.matrix);
    }
    this.birds.instanceMatrix.needsUpdate = true;
  }

  private updateButterflies(amount: number): void {
    const n = Math.round(BUTTERFLIES * amount);
    this.butterflies.count = n;
    if (n === 0) return;
    const t = this.t;
    for (let i = 0; i < n; i++) {
      const s = this.flySeeds.subarray((BIRDS + i) * 4, (BIRDS + i) * 4 + 4);
      const g = GARDENS[i % GARDENS.length] as { x: number; z: number };
      const a = t * (0.5 + (s[0] as number) * 0.4) + (s[1] as number) * 6;
      const x = g.x + Math.cos(a) * (1.6 + (s[2] as number) * 1.5) + Math.sin(t * 1.3 + i) * 0.4;
      const z = g.z + Math.sin(a * 1.3) * (1.2 + (s[3] as number));
      const y = GROUND + 0.6 + Math.abs(Math.sin(t * 0.9 + i * 2)) * 0.9;
      this.tmp.position.set(x, y, z);
      this.tmp.rotation.set(0, -a, 0);
      const flap = Math.sin(t * 16 + i * 2.1);
      this.tmp.scale.set(1, flap, 1);
      this.tmp.updateMatrix();
      this.butterflies.setMatrixAt(i, this.tmp.matrix);
    }
    this.butterflies.instanceMatrix.needsUpdate = true;
  }

  private updateDrift(amount: number, camera: Vector3): void {
    const kind = this.driftKind;
    const n = kind && amount > 0 ? this.driftCount : 0;
    this.drifters.count = n;
    if (!kind || n === 0) return;
    const motion = driftMotion(kind);
    const t = this.t;
    const bx = DRIFT_BOX.x;
    const by = DRIFT_BOX.y;
    const bz = DRIFT_BOX.z;
    const wrap = (v: number, size: number): number => (((v % size) + size) % size) - size / 2;
    for (let i = 0; i < n; i++) {
      const s = this.driftSeeds.subarray(i * 5, i * 5 + 5);
      const fall = motion.fall * (0.7 + (s[3] as number) * 0.6);
      // a drifter lives in a box that moves with the camera: it wraps round the box's sides as the
      // walker moves
      const x =
        camera.x +
        wrap((s[0] as number) * bx - camera.x + Math.sin(t * 0.7 + i) * motion.sway + t * 0.35, bx);
      const z =
        camera.z +
        wrap((s[2] as number) * bz - camera.z + Math.cos(t * 0.6 + i * 1.3) * motion.sway, bz);
      const yRel = wrap((s[1] as number) * by - t * fall, by);
      const y = Math.max(GROUND + 0.05, camera.y + yRel + 2);
      this.tmp.position.set(x, y, z);
      const spin = motion.spin * (0.5 + (s[4] as number));
      this.tmp.rotation.set(
        t * spin + i,
        t * spin * 0.7 + i * 0.5,
        kind === 'snow' ? 0 : t * spin * 0.4,
      );
      const k = kind === 'snow' ? 0.8 : kind === 'seed' ? 0.6 : 1 + (s[4] as number) * 0.6;
      // the box round the camera reaches through the walls: a flake inside a room is not drawn
      const shown = insideAny(this.indoor, x, y, z) ? 0 : k;
      this.tmp.scale.set(shown, shown, shown);
      this.tmp.updateMatrix();
      this.drifters.setMatrixAt(i, this.tmp.matrix);
    }
    this.drifters.instanceMatrix.needsUpdate = true;
  }

  private updateFireflies(amount: number, camera: Vector3): void {
    this.fireflyMat.opacity = amount * (0.75 + Math.sin(this.t * 2.3) * 0.25);
    this.fireflies.visible = amount > 0.02;
    if (!this.fireflies.visible) return;
    const pos = this.fireflies.geometry.getAttribute('position') as BufferAttribute;
    const t = this.t;
    for (let i = 0; i < FIREFLIES; i++) {
      const s = this.driftSeeds.subarray((i % MAX_DRIFT) * 5, (i % MAX_DRIFT) * 5 + 5);
      const wrap = (v: number, size: number): number => (((v % size) + size) % size) - size / 2;
      const x =
        camera.x +
        wrap(
          (s[2] as number) * FIREFLY_BOX.x - camera.x + Math.sin(t * 0.3 + i) * 1.4,
          FIREFLY_BOX.x,
        );
      const z =
        camera.z +
        wrap(
          (s[0] as number) * FIREFLY_BOX.z - camera.z + Math.cos(t * 0.25 + i * 1.7) * 1.4,
          FIREFLY_BOX.z,
        );
      const y = GROUND + 0.4 + (s[1] as number) * 1.6 + Math.sin(t * 0.8 + i) * 0.3;
      pos.setXYZ(i, x, insideAny(this.indoor, x, y, z) ? HIDDEN_Y : y, z);
    }
    pos.needsUpdate = true;
  }

  /** dev and the capture script: what is about right now */
  describe(): Record<string, unknown> {
    return {
      enabled: this.on,
      season: this.season,
      birds: this.birds.count,
      butterflies: this.butterflies.count,
      drifters: this.drifters.count,
      fireflies: this.fireflies.visible,
      trees: this.plan.trees.length,
      hills: this.plan.hills.length,
      clouds: this.plan.clouds.length,
    };
  }

  dispose(): void {
    this.setEnabled(false);
    for (const o of this.owned) o.dispose();
    for (const mesh of [
      this.roundTrees,
      this.coneTrees,
      this.trunks,
      this.clouds,
      this.birds,
      this.butterflies,
      this.drifters,
    ])
      mesh.dispose();
  }
}
