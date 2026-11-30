// The user's home tools in action (Crew House)

import {
  Group,
  Mesh,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type Camera,
  type Object3D,
} from 'three';
import { toonMaterial } from '../../office/scene/style/toon';
import { ALBUM_KEY, addPhoto, parseAlbum, type Photo } from './album';
import { BALL_RADIUS, stepBall, tossBall, type Ball, type BallRay } from './ballPhysics';
import type { Effects } from './Effects';
import type { PlantTarget } from '../interior/Interior';
import type { ToySfx } from './toySfx';
import {
  TOOL_BY_ID,
  blockedReason,
  catchBall,
  holsterTool,
  initialTools,
  pressTool,
  reconcileTools,
  tickTools,
  spendTool,
  zoomBy,
  type ToolContext,
  type ToolId,
  type ToolState,
} from './toolBelt';
import { ViewModel } from './ViewModel';

export interface ToolProbe {
  eye: Vector3;
  dir: Vector3;
  feet: Vector3;
  camera: Camera;
  walking: boolean;
  speed: number;
  reduced: boolean;
  level: number;
}

export interface ToolHost {
  root: Object3D;
  effects: Effects;
  sfx: ToySfx;
  ray: BallRay;
  // The plants within reach on this floor, nearest first.
  plants(level: number, x: number, z: number): PlantTarget[];
  water(uid: string): { kind: 'damp' } | { kind: 'watered'; grew: boolean; stage: number };
  capture(): string | null;
  place(): string;
  onAlbum(album: readonly Photo[]): void;
  // The floor height under the user (water lands there).
  floorY(): number;
}

export interface ToolView {
  equipped: ToolId | null;
  ready: number;
  zoom: number;
  ballOut: boolean;
  note: string | null;
  polaroid: Photo | null;
  flash: number;
  photos: number;
  aim: string | null;
}

const _v = new Vector3();
const _w = new Vector3();

function ballMesh(): Group {
  const g = new Group();
  const b = new Mesh(new SphereGeometry(BALL_RADIUS, 18, 14), toonMaterial('#F28B82'));
  const band = new Mesh(
    new TorusGeometry(BALL_RADIUS * 0.98, 0.018, 8, 24),
    toonMaterial('#FFF1D6'),
  );
  band.rotation.x = Math.PI / 2.4;
  b.add(band);
  b.castShadow = true;
  g.add(b);
  return g;
}

function readAlbum(): Photo[] {
  try {
    return parseAlbum(window.localStorage.getItem(ALBUM_KEY));
  } catch {
    return [];
  }
}

export class HomeTools {
  state: ToolState = initialTools();
  readonly view = new ViewModel(['camera', 'can', 'ball']);
  private ctx: ToolContext = { walking: false };
  private pending: { tool: ToolId; at: number } | null = null;
  private clock = 0;
  private last: ToolProbe | null = null;
  private ball: Ball | null = null;
  private ballObj: Group | null = null;
  private ballLevel = 0;
  private noteText: { text: string; until: number } | null = null;
  private polaroid: { photo: Photo; until: number } | null = null;
  private flash = 0;
  private aimText: string | null = null;
  album: Photo[] = readAlbum();
  readonly uses: Record<ToolId, number> = { camera: 0, can: 0, ball: 0 };
  private readonly listeners = new Set<() => void>();
  private snapshot: ToolView = this.makeView();

  constructor(private readonly host: ToolHost) {}

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getView = (): ToolView => this.snapshot;

  private makeView(): ToolView {
    const eq = this.state.equipped;
    return {
      equipped: eq,
      ready: eq ? this.ready : 1,
      zoom: this.state.zoom,
      ballOut: this.state.ballOut,
      note: this.noteText?.text ?? null,
      polaroid: this.polaroid?.photo ?? null,
      flash: Math.round(this.flash * 20) / 20,
      photos: this.album.length,
      aim: this.aimText,
    };
  }

  private publish(): void {
    const next = this.makeView();
    const s = this.snapshot;
    if (
      s.equipped === next.equipped &&
      s.ready === next.ready &&
      s.zoom === next.zoom &&
      s.ballOut === next.ballOut &&
      s.note === next.note &&
      s.polaroid === next.polaroid &&
      s.flash === next.flash &&
      s.photos === next.photos &&
      s.aim === next.aim
    )
      return;
    this.snapshot = next;
    for (const fn of this.listeners) fn();
  }

  // A key. True when the tools took it (1 to 3, Q with a tool in hand).
  key(k: string): boolean {
    if (!this.ctx.walking) return false;
    if (k === '1' || k === '2' || k === '3') {
      const before = this.state.equipped;
      this.state = pressTool(this.state, k, this.ctx);
      if (this.state.equipped !== before) this.applyEquipped();
      if (this.state.equipped) this.host.sfx.play('equip', 0.6);
      this.publish();
      return true;
    }
    if (k === 'q' && this.state.equipped) {
      this.holsterAll();
      return true;
    }
    return false;
  }

  wheel(deltaY: number): boolean {
    if (this.state.equipped !== 'camera' || !this.ctx.walking || deltaY === 0) return false;
    this.state = zoomBy(this.state, deltaY < 0 ? 1 : -1);
    this.publish();
    return true;
  }

  pointerDown(): boolean {
    const eq = this.state.equipped;
    if (!eq || !this.ctx.walking) return false;
    const why = blockedReason(this.state, this.ctx);
    if (why === 'ball_out') {
      this.say('The ball is out: walk over it or press E on it to pick it up.');
      return true;
    }
    if (why !== null) return true;
    if (eq === 'can' && !this.aimed()) {
      this.say('Aim at a plant to water it.');
      return true;
    }
    this.state = spendTool(this.state, this.ctx);
    const def = TOOL_BY_ID[eq];
    this.view.trigger(def.cooldown);
    this.pending = { tool: eq, at: this.clock + (this.last?.reduced ? 0.03 : def.windup) };
    this.publish();
    return true;
  }

  holsterAll(): void {
    if (this.state.equipped === null) return;
    this.state = holsterTool(this.state);
    this.applyEquipped();
    this.publish();
  }

  private applyEquipped(): void {
    this.view.setEquipped(this.state.equipped);
    this.pending = null;
  }

  ballTarget(level: number): { x: number; y: number; z: number } | null {
    if (!this.ball || this.ballLevel !== level) return null;
    return { x: this.ball.x, y: this.ball.y, z: this.ball.z };
  }

  pickUpBall(): void {
    if (!this.ball) return;
    this.ball = null;
    this.ballObj?.removeFromParent();
    this.state = catchBall(this.state);
    this.host.sfx.play('equip', 0.5);
    this.publish();
  }

  /** The zoom the first-person camera should use (1 = the walking view) */
  get zoom(): number {
    return this.state.equipped === 'camera' ? this.state.zoom : 1;
  }

  get ready(): number {
    const eq = this.state.equipped;
    if (!eq) return 1;
    const cd = TOOL_BY_ID[eq].cooldown;
    return Math.max(0, Math.min(1, 1 - (this.state.busyUntil - this.clock) / cd));
  }

  update(dt: number, probe: ToolProbe): void {
    this.clock += dt;
    this.last = probe;
    this.state = tickTools(this.state, this.clock);
    this.ctx = { walking: probe.walking };
    const before = this.state.equipped;
    this.state = reconcileTools(this.state, this.ctx);
    if (this.state.equipped !== before) this.applyEquipped();
    if (probe.camera.parent !== this.host.root) this.host.root.add(probe.camera);
    this.view.attach(probe.camera);
    this.view.reduced = probe.reduced;
    this.view.walk = Math.min(1, probe.speed / 4);
    this.view.ballOut = this.state.ballOut;
    this.view.aim = (this.state.zoom - 1) / 1.5;
    this.view.group.visible = this.state.equipped !== null && probe.walking;
    this.view.update(dt);
    // what the can is aimed at
    this.aimText = null;
    if (this.state.equipped === 'can' && probe.walking) {
      const p = this.aimed();
      this.aimText = p ? `${p.name} · ${p.status}` : null;
    }
    if (this.pending && this.clock >= this.pending.at) {
      const tool = this.pending.tool;
      this.pending = null;
      if (this.state.equipped === tool) this.fire(tool, probe);
    }
    this.stepBall(dt, probe);
    this.flash = Math.max(0, this.flash - dt * 3.2);
    if (this.noteText && this.clock > this.noteText.until) this.noteText = null;
    if (this.polaroid && this.clock > this.polaroid.until) this.polaroid = null;
    this.publish();
  }

  // The plant in front of the can: the nearest within reach whose stem the crosshair passes close
  // to
  private aimed(): PlantTarget | null {
    const p = this.last;
    if (!p) return null;
    const plants = this.host.plants(p.level, p.feet.x, p.feet.z);
    let best: { t: PlantTarget; d: number } | null = null;
    for (const t of plants) {
      // the distance from the plant's axis to the gaze, in the horizontal plane, at the plant's
      // distance
      const dx = t.x - p.eye.x;
      const dz = t.z - p.eye.z;
      const along = dx * p.dir.x + dz * p.dir.z;
      if (along <= 0.2) continue;
      const hl = Math.hypot(p.dir.x, p.dir.z) || 1;
      const off = Math.abs(dx * p.dir.z - dz * p.dir.x) / hl;
      if (off > t.radius + 0.35) continue;
      // not through a wall or a bookcase: the line from the eyes to the leaves must be clear up to
      // the plant
      const ty = Math.max(t.y, t.top - 0.2) - p.eye.y;
      const dist = Math.hypot(dx, ty, dz);
      const hit = this.host.ray(p.eye.x, p.eye.y, p.eye.z, dx / dist, ty / dist, dz / dist, dist);
      if (hit && hit.t < dist - t.radius - 0.35) continue;
      const score = off + along * 0.1;
      if (!best || score < best.d) best = { t, d: score };
    }
    return best?.t ?? null;
  }

  private fire(tool: ToolId, probe: ToolProbe): void {
    this.uses[tool]++;
    if (tool === 'camera') this.snap();
    else if (tool === 'can') this.pour(probe);
    else this.toss(probe);
  }

  private snap(): void {
    const was = this.view.group.visible;
    this.view.group.visible = false;
    const url = this.host.capture();
    this.view.group.visible = was;
    this.host.sfx.play('shutter', 0.9);
    this.flash = this.last?.reduced ? 0.35 : 1;
    if (!url) {
      this.say('The camera could not take that one.');
      return;
    }
    const photo: Photo = {
      id: `p${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`,
      at: Date.now(),
      url,
      place: this.host.place().slice(0, 60),
    };
    this.album = addPhoto(this.album, photo);
    try {
      window.localStorage.setItem(ALBUM_KEY, JSON.stringify(this.album));
    } catch {
      // too big for the store: keep the newest few
      this.album = this.album.slice(0, 6);
      try {
        window.localStorage.setItem(ALBUM_KEY, JSON.stringify(this.album));
      } catch {
        // the session keeps them
      }
    }
    this.polaroid = { photo, until: this.clock + 3.6 };
    this.host.onAlbum(this.album);
  }

  private pour(probe: ToolProbe): void {
    const plant = this.aimed();
    if (!plant) return;
    this.view.muzzle(_v);
    probe.camera.localToWorld(_v);
    const floor = this.host.floorY();
    this.host.effects.pour(_v.x, _v.y, _v.z, plant.x, plant.y, plant.z, floor + 0.01);
    this.host.sfx.play('pour', 0.8);
    const r = this.host.water(plant.uid);
    window.setTimeout(() => {
      this.host.effects.droplets(plant.x, plant.y, plant.z, 8, 0.9, plant.y - 0.02);
      if (r.kind === 'watered') {
        this.host.effects.sparkle(
          plant.x,
          plant.top - 0.15,
          plant.z,
          r.grew ? 26 : 12,
          plant.radius,
        );
        this.host.sfx.play('sparkle', r.grew ? 0.8 : 0.45);
      }
    }, 330);
    if (r.kind === 'damp')
      this.say(`The ${plant.name.toLowerCase()} was just watered: it is happy.`);
    else if (r.grew)
      this.say(
        r.stage >= 4
          ? `The ${plant.name.toLowerCase()} is thriving.`
          : `The ${plant.name.toLowerCase()} grew a little.`,
      );
    else this.say(`Watered. It grows again tomorrow.`);
  }

  private toss(probe: ToolProbe): void {
    this.view.muzzle(_v);
    probe.camera.localToWorld(_v);
    // start the ball just in front of the eyes (never inside a wall in front of the hand)
    _w.copy(probe.eye).addScaledVector(probe.dir, 0.35);
    _w.y -= 0.15;
    this.ball = tossBall({ x: _w.x, y: _w.y, z: _w.z }, probe.dir);
    this.ballLevel = probe.level;
    this.ballObj ??= ballMesh();
    this.host.root.add(this.ballObj);
    this.ballObj.position.copy(_w);
    this.host.sfx.play('toss', 0.7);
  }

  private stepBall(dt: number, probe: ToolProbe): void {
    const b = this.ball;
    if (!b || !this.ballObj) return;
    if (!b.resting) {
      const bounces = stepBall(b, dt, this.host.ray);
      for (const s of bounces) this.host.sfx.play('bounce', Math.min(1, s / 5));
      this.ballObj.position.set(b.x, b.y, b.z);
      const mesh = this.ballObj.children[0];
      if (mesh) {
        _v.set(b.ax, 0, b.az);
        mesh.setRotationFromAxisAngle(_v, b.roll);
      }
      // a ball that fell out of the world comes back to the hand
      if (b.y < probe.feet.y - 30) this.pickUpBall();
    }
    // walking over it picks it up (once it has landed)
    if (this.ball && b.resting) {
      const d = Math.hypot(b.x - probe.feet.x, b.z - probe.feet.z);
      if (d < 0.55 && Math.abs(b.y - probe.feet.y) < 0.8) this.pickUpBall();
    }
  }

  private say(text: string): void {
    this.noteText = { text, until: this.clock + 3.4 };
    this.publish();
  }

  describe(): Record<string, unknown> {
    return {
      equipped: this.state.equipped,
      zoom: this.state.zoom,
      ballOut: this.state.ballOut,
      ball: this.ball
        ? { x: this.ball.x, y: this.ball.y, z: this.ball.z, resting: this.ball.resting }
        : null,
      uses: this.uses,
      photos: this.album.length,
      note: this.noteText?.text ?? null,
      aim: this.aimText,
    };
  }

  dispose(): void {
    this.ballObj?.removeFromParent();
    this.view.dispose();
    this.listeners.clear();
  }
}
