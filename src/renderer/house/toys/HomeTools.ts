// The user's home tools in action (Crew House)

import {
  CircleGeometry,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type Camera,
  type MeshToonMaterial,
  type Object3D,
} from 'three';
import { toonMaterial } from '../../office/scene/style/toon';
import { developPhoto } from '../photos/develop';
import { photoAlbum, type PhotoAlbum } from '../photos/PhotoAlbum';
import type { PhotoFilter, PhotoMeta } from '../photos/albumModel';
import { FILTER_NAMES } from '../photos/albumModel';
import {
  BALL_RADIUS,
  predictArc,
  stepBall,
  tossBall,
  type Ball,
  type BallRay,
} from './ballPhysics';
import { BLOW_EVERY, MAX_BUBBLES, blowBubble, stepBubble, wobble, type Bubble } from './bubbles';
import { makeBubbleGeometry, makeBubbleMaterial, makeHighlightGeometry } from './bubbleLook';
import type { Effects } from './Effects';
import type { ToySfx } from './toySfx';
import {
  TOOL_BY_ID,
  catchBall,
  chargeLevel,
  chargePower,
  cycleFilter,
  cycleTool,
  holsterTool,
  initialTools,
  press,
  pressTool,
  reconcileTools,
  release,
  throwSpeed,
  tickTools,
  togglePhotoMode,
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
  // Under the user's roof (the ball and the bubbles meet a ceiling there).
  indoors?: boolean;
}

export interface ToolHost {
  root: Object3D;
  effects: Effects;
  sfx: ToySfx;
  ray: BallRay;
  // the view as it is now (the tools hidden), as a raw canvas, or null.
  capture(): HTMLCanvasElement | null;
  place(): string;
  floorY(): number;
  snowing?(): boolean;
}

export interface ToolView {
  equipped: ToolId | null;
  // 0..1: the cooldown, or the ball's wind-up while it is held.
  ready: number;
  charging: boolean;
  zoom: number;
  ballOut: boolean;
  note: string | null;
  /** The newest photo while its polaroid shows (a few seconds after the shutter), else null */
  polaroid: PhotoMeta | null;
  /** 0..1, the shutter's white flash */
  flash: number;
  filter: PhotoFilter;
  photoMode: boolean;
  snowball: boolean;
}

export const POLAROID_S = 7;
const ARC_DOTS = 40;
const ARC_EVERY = 0.04;
const RECALL_S = 0.5;
const CATCH_REACH = 0.55;
const THROW_LIFT = 0.12;
const CEILING = 2.95;

const _v = new Vector3();
const _w = new Vector3();
const _hand = new Vector3();

// The thrown ball: the coral toy ball with its cream band, or a packed snowball (a round white
// lump).
function ballMesh(snow: boolean): Group {
  const g = new Group();
  if (snow) {
    const b = new Mesh(new IcosahedronGeometry(BALL_RADIUS * 1.04, 1), toonMaterial('#F4F8FF'));
    b.castShadow = true;
    g.add(b);
    return g;
  }
  const b = new Mesh(new SphereGeometry(BALL_RADIUS, 18, 14), toonMaterial('#F28B82'));
  const band = new Mesh(
    new TorusGeometry(BALL_RADIUS * 0.99, 0.012, 8, 28),
    toonMaterial('#FFF1D6'),
  );
  band.rotation.x = Math.PI / 2.4;
  b.add(band);
  b.castShadow = true;
  g.add(b);
  return g;
}

interface Recall {
  from: Vector3;
  t: number;
}

export class HomeTools {
  state: ToolState = initialTools();
  private readonly film: MeshToonMaterial = makeBubbleMaterial();
  private readonly bubbleGeo = makeBubbleGeometry();
  private readonly dotGeo = makeHighlightGeometry();
  readonly view = new ViewModel(['camera', 'bubbles', 'ball'], this.film);
  private ctx: ToolContext = { walking: false };
  private pendingShot: number | null = null;
  private clock = 0;
  private last: ToolProbe | null = null;
  private ball: Ball | null = null;
  private ballObj: Group | null = null;
  private ballIsSnow = false;
  // It is snowing and the user is outdoors: a ball taken out is a snowball.
  private snowy = false;
  private ballLevel = 0;
  private ballAge = 0;
  private ballBounces = 0;
  private recall: Recall | null = null;
  private noteText: { text: string; until: number } | null = null;
  private polaroid: { photo: PhotoMeta; until: number } | null = null;
  private flash = 0;
  private readonly bubbles: { b: Bubble; mesh: Mesh }[] = [];
  private readonly bubblePool: Mesh[] = [];
  private blowClock = 0;
  private readonly popLog: string[] = [];
  private ceil = Infinity;
  private readonly worldRay: BallRay = (ox, oy, oz, dx, dy, dz, far) => {
    const hit = this.host.ray(ox, oy, oz, dx, dy, dz, far);
    if (dy > 1e-6 && Number.isFinite(this.ceil)) {
      const len = Math.hypot(dx, dy, dz) || 1;
      const t = ((this.ceil - oy) / dy) * len;
      if (t >= 0 && t <= far && (!hit || t < hit.t)) return { t, nx: 0, ny: -1, nz: 0 };
    }
    return hit;
  };
  private blowSound = 0;
  private readonly arc = new Group();
  private readonly arcDots: Mesh[] = [];
  private readonly arcMark = new Group();
  private arcAt = -1;
  private readonly primer: Mesh;
  private readonly album: PhotoAlbum = photoAlbum();
  private seed = 1;
  readonly uses: Record<ToolId, number> & { catches: number; recalls: number; pops: number } = {
    camera: 0,
    bubbles: 0,
    ball: 0,
    catches: 0,
    recalls: 0,
    pops: 0,
  };
  private readonly listeners = new Set<() => void>();
  private snapshot: ToolView;

  constructor(private readonly host: ToolHost) {
    // the aim arc: white and amber dots and a coral ring where it lands
    this.arc.name = 'BallArc';
    const dotGeo = new SphereGeometry(0.03, 8, 6);
    const dotMat = new MeshBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.85 });
    for (let i = 0; i < ARC_DOTS; i++) {
      const d = new Mesh(dotGeo, dotMat);
      d.userData.noAO = true;
      this.arcDots.push(d);
      this.arc.add(d);
    }
    const markMat = new MeshBasicMaterial({
      color: '#FFFFFF',
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const ring = new Mesh(new RingGeometry(0.15, 0.2, 28), markMat);
    const dot = new Mesh(new CircleGeometry(0.05, 14), markMat);
    ring.rotation.x = dot.rotation.x = -Math.PI / 2;
    this.arcMark.add(ring, dot);
    this.arc.add(this.arcMark);
    this.arc.visible = false;
    host.root.add(this.arc);
    // one invisible bubble always in the scene
    this.primer = new Mesh(this.bubbleGeo, this.film);
    this.primer.scale.setScalar(1e-4);
    this.primer.frustumCulled = false;
    this.primer.name = 'BubblePrimer';
    host.root.add(this.primer);
    this.snapshot = this.makeView();
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getView = (): ToolView => this.snapshot;

  private makeView(): ToolView {
    const eq = this.state.equipped;
    const charging = this.state.chargeFrom !== null;
    return {
      equipped: eq,
      ready: charging ? Math.round(chargeLevel(this.state) * 50) / 50 : eq ? this.ready : 1,
      charging,
      zoom: this.state.zoom,
      ballOut: this.state.ballOut,
      note: this.noteText?.text ?? null,
      polaroid: this.polaroid?.photo ?? null,
      flash: Math.round(this.flash * 20) / 20,
      filter: this.state.filter,
      photoMode: this.state.photoMode,
      snowball: this.snowy,
    };
  }

  private publish(): void {
    const next = this.makeView();
    const s = this.snapshot;
    if (
      s.equipped === next.equipped &&
      s.ready === next.ready &&
      s.charging === next.charging &&
      s.zoom === next.zoom &&
      s.ballOut === next.ballOut &&
      s.note === next.note &&
      s.polaroid === next.polaroid &&
      s.flash === next.flash &&
      s.filter === next.filter &&
      s.photoMode === next.photoMode &&
      s.snowball === next.snowball
    )
      return;
    this.snapshot = next;
    for (const fn of this.listeners) fn();
  }

  private rand = (): number => {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  };

  key(k: string): boolean {
    if (!this.ctx.walking) return false;
    if (k === '1' || k === '2' || k === '3') {
      this.setState(pressTool(this.state, k, this.ctx));
      if (this.state.equipped) this.host.sfx.play('equip', 0.6);
      return true;
    }
    if (k === 'q' && this.state.equipped) {
      this.holsterAll();
      return true;
    }
    if (this.state.equipped === 'camera' && k === 'r') {
      this.setState(cycleFilter(this.state));
      this.host.sfx.play('click', 0.5);
      this.say(`Look: ${FILTER_NAMES[this.state.filter]}`);
      return true;
    }
    if (this.state.equipped === 'camera' && k === 'x') {
      this.setState(togglePhotoMode(this.state));
      this.host.sfx.play('click', 0.4);
      return true;
    }
    return false;
  }

  // The wheel: the camera zooms; with another tool in hand it picks the next tool.
  wheel(deltaY: number): boolean {
    if (!this.state.equipped || !this.ctx.walking || deltaY === 0) return false;
    const dir: 1 | -1 = deltaY < 0 ? 1 : -1;
    if (this.state.equipped === 'camera') {
      this.setState(zoomBy(this.state, dir));
      return true;
    }
    this.setState(cycleTool(this.state, deltaY > 0 ? 1 : -1, this.ctx));
    this.host.sfx.play('equip', 0.4);
    return true;
  }

  pointerDown(): boolean {
    const eq = this.state.equipped;
    if (!eq || !this.ctx.walking) return false;
    const { state, action } = press(this.state, this.ctx);
    this.state = state;
    switch (action) {
      case 'shoot':
        this.uses.camera++;
        this.view.trigger(TOOL_BY_ID.camera.cooldown);
        this.pendingShot = this.clock + (this.last?.reduced ? 0.02 : 0.05);
        break;
      case 'blow':
        this.blowClock = 0;
        this.view.blowing = true;
        break;
      case 'charge':
        this.arcAt = -1;
        break;
      case 'recall':
        this.startRecall();
        break;
    }
    this.publish();
    return true;
  }

  pointerUp(): boolean {
    const { state, action } = release(this.state, this.ctx);
    if (state === this.state) return false;
    this.state = state;
    this.view.blowing = false;
    this.arc.visible = false;
    if (action?.kind === 'throw' && this.last) this.throwBall(this.last, action.power);
    if (action?.kind === 'big_bubble' && this.last) this.blow(this.last, true);
    this.publish();
    return true;
  }

  holsterAll(): void {
    if (this.state.equipped === null) return;
    this.setState(holsterTool(this.state));
  }

  private setState(next: ToolState): void {
    const before = this.state.equipped;
    this.state = next;
    if (this.state.equipped !== before) {
      this.view.setEquipped(this.state.equipped);
      this.pendingShot = null;
    }
    if (this.state.chargeFrom === null) this.arc.visible = false;
    this.view.blowing = this.state.blowFrom !== null;
    this.publish();
  }

  // The ball lying (or rolling) on this floor, world metres, for the crosshair.
  ballTarget(level: number): { x: number; y: number; z: number } | null {
    if (!this.ball || this.ballLevel !== level || this.recall) return null;
    return { x: this.ball.x, y: this.ball.y, z: this.ball.z };
  }

  pickUpBall(): void {
    if (!this.ball) return;
    this.ball = null;
    this.recall = null;
    this.ballObj?.removeFromParent();
    this.state = catchBall(this.state);
    this.host.sfx.play('catch', 0.6);
    this.publish();
  }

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
    const reconciled = reconcileTools(this.state, this.ctx);
    if (reconciled !== this.state) this.setState(reconciled);
    if (probe.camera.parent !== this.host.root) this.host.root.add(probe.camera);
    this.view.attach(probe.camera);
    this.view.reduced = probe.reduced;
    this.view.walk = Math.min(1, probe.speed / 4);
    this.view.ballOut = this.state.ballOut;
    this.snowy = !!this.host.snowing?.() && !probe.indoors;
    this.view.setSnow(this.snowy);
    this.view.aim = (this.state.zoom - 1) / 1.5;
    this.view.charge = chargeLevel(this.state);
    // photo mode: nothing in the hands blocks the picture
    this.view.group.visible =
      this.state.equipped !== null && probe.walking && !this.state.photoMode;
    this.ceil = probe.indoors ? this.host.floorY() + CEILING : Infinity;
    this.view.update(dt);
    if (this.pendingShot !== null && this.clock >= this.pendingShot) {
      this.pendingShot = null;
      if (this.state.equipped === 'camera') this.snap();
    }
    if (this.state.chargeFrom !== null) this.showArc(probe);
    if (this.state.blowFrom !== null) {
      this.blowClock -= dt;
      if (this.blowClock <= 0) {
        this.blowClock = BLOW_EVERY;
        this.blow(probe, false);
      }
    }
    this.stepBubbles(dt, probe);
    this.stepBall(dt, probe);
    this.flash = Math.max(0, this.flash - dt * 3.2);
    if (this.noteText && this.clock > this.noteText.until) this.noteText = null;
    if (this.polaroid && this.clock > this.polaroid.until) this.polaroid = null;
    this.publish();
  }

  private snap(): void {
    const was = this.view.group.visible;
    const arc = this.arc.visible;
    this.view.group.visible = false;
    this.arc.visible = false;
    const raw = this.host.capture();
    this.view.group.visible = was;
    this.arc.visible = arc;
    this.host.sfx.play('shutter', 0.9);
    this.flash = this.last?.reduced ? 0.35 : 1;
    const dev = raw ? developPhoto(raw, this.state.filter) : null;
    if (!dev) {
      this.say('The camera could not take that one.');
      return;
    }
    const place = this.host.place();
    void this.album.add({ ...dev, place, filter: this.state.filter }).then((photo) => {
      if (photo) this.polaroid = { photo, until: this.clock + POLAROID_S };
      else this.say(this.album.getState().note ?? 'The camera could not keep that one.');
      this.publish();
    });
  }

  dismissPolaroid(): void {
    this.polaroid = null;
    this.publish();
  }

  private blow(probe: ToolProbe, big: boolean): void {
    if (this.bubbles.length >= MAX_BUBBLES) {
      // the oldest pops to make room: the stream never stops
      const oldest = this.bubbles[0];
      if (oldest) this.pop(0, probe, true);
    }
    this.view.muzzle(_v);
    probe.camera.localToWorld(_v);
    // toward where you look (a point a couple of metres down the gaze), not parallel to it from the
    // hand
    _w.copy(probe.eye).addScaledVector(probe.dir, 2.5).sub(_v);
    const b = blowBubble({ x: _v.x, y: _v.y, z: _v.z }, _w, this.rand, big);
    const mesh = this.bubblePool.pop() ?? this.makeBubbleMesh();
    this.host.root.add(mesh);
    mesh.position.set(b.x, b.y, b.z);
    mesh.scale.setScalar(b.r);
    this.bubbles.push({ b, mesh });
    this.uses.bubbles++;
    if (big) {
      this.view.trigger(0.35);
      this.host.sfx.play('blow', 0.8);
    } else if (this.clock - this.blowSound > 0.32) {
      this.blowSound = this.clock;
      this.host.sfx.play('blow', 0.45);
    }
  }

  private makeBubbleMesh(): Mesh {
    const m = new Mesh(this.bubbleGeo, this.film);
    m.renderOrder = 20;
    m.userData.noAO = true;
    const hi = new Mesh(this.dotGeo, toonMaterial('#FFFFFF'));
    hi.position.set(-0.45, 0.5, 0.55);
    hi.userData.noAO = true;
    m.add(hi);
    return m;
  }

  private pop(i: number, probe: ToolProbe, quiet = false): void {
    const entry = this.bubbles[i];
    if (!entry) return;
    this.bubbles.splice(i, 1);
    entry.mesh.removeFromParent();
    this.bubblePool.push(entry.mesh);
    this.uses.pops++;
    const { b } = entry;
    const fx = this.host.effects;
    const n = probe.reduced ? 3 : 7;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + this.rand();
      const up = this.rand() - 0.3;
      fx.spawn({
        x: b.x,
        y: b.y,
        z: b.z,
        vx: Math.cos(a) * 0.9 * (b.r / 0.08),
        vy: up * 0.8,
        vz: Math.sin(a) * 0.9 * (b.r / 0.08),
        life: 0.22 + this.rand() * 0.12,
        size: 0.03 + b.r * 0.15,
        size1: 0.004,
        color: this.rand() < 0.5 ? '#EAF7FF' : '#FFE9F6',
        drag: 4,
        gravity: 1.5,
        fade: 0.5,
        shape: 1,
      });
    }
    if (quiet) return;
    const d = Math.hypot(b.x - probe.eye.x, b.y - probe.eye.y, b.z - probe.eye.z);
    if (d > 9) return;
    const pitch = Math.max(0.7, Math.min(1.8, 0.075 / b.r));
    this.host.sfx.play('pop', 0.55 / (1 + d * 0.35), 0, pitch);
  }

  private stepBubbles(dt: number, probe: ToolProbe): void {
    let sounds = 0;
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const entry = this.bubbles[i] as { b: Bubble; mesh: Mesh };
      const b = entry.b;
      let why: string | null = stepBubble(b, dt, this.worldRay) === 'pop' ? 'touch' : null;
      if (why && b.age >= b.life) why = 'time';
      // a bubble that drifts into the user's face, or meets the ball, or reaches the ceiling, pops
      // too
      if (!why && b.age > 0.6) {
        const d = Math.hypot(b.x - probe.eye.x, b.y - probe.eye.y, b.z - probe.eye.z);
        if (d < b.r + 0.18) why = 'face';
      }
      if (!why && this.ball && !this.ball.resting) {
        const d = Math.hypot(b.x - this.ball.x, b.y - this.ball.y, b.z - this.ball.z);
        if (d < b.r + BALL_RADIUS) why = 'ball';
      }
      if (why) {
        this.popLog.push(`${why}@${b.age.toFixed(2)}`);
        if (this.popLog.length > 16) this.popLog.shift();
        this.pop(i, probe, sounds >= 3);
        sounds++;
        continue;
      }
      entry.mesh.position.set(b.x, b.y, b.z);
      const [sx, sy, sz] = wobble(b);
      // the last half second: it thins out before it pops
      const fade = Math.min(1, (b.life - b.age) / 0.5);
      entry.mesh.scale.set(b.r * sx * (0.9 + 0.1 * fade), b.r * sy, b.r * sz);
    }
  }

  // Where the ball leaves the hand: just in front of the eyes (never inside a wall in front of the
  // hand).
  private launchPoint(probe: ToolProbe, out: Vector3): Vector3 {
    out.copy(probe.eye).addScaledVector(probe.dir, 0.35);
    out.y -= 0.15;
    return out;
  }

  private showArc(probe: ToolProbe): void {
    if (this.state.ballOut) return;
    this.arc.visible = probe.walking;
    // the arc is worked out at 20 Hz (a full flight is a few hundred ray casts)
    if (this.clock - this.arcAt < 0.05) return;
    this.arcAt = this.clock;

    const from = this.launchPoint(probe, _w);
    const { points, landed } = predictArc(
      from,
      probe.dir,
      throwSpeed(chargePower(this.state.now - (this.state.chargeFrom ?? this.state.now))),
      this.worldRay,
      ARC_DOTS * ARC_EVERY,
      ARC_EVERY,
      THROW_LIFT,
    );
    for (let i = 0; i < this.arcDots.length; i++) {
      const dot = this.arcDots[i] as Mesh;
      const p = points[i + 1];
      dot.visible = !!p;
      if (p) {
        dot.position.set(p.x, p.y, p.z);
        dot.scale.setScalar(1 - (i / this.arcDots.length) * 0.55);
      }
    }
    // the landing target lies on the floor under where the ball first comes down (not for a wall or
    // a ceiling hit)
    const floor = landed ? this.worldRay(landed.x, landed.y + 0.1, landed.z, 0, -1, 0, 1.5) : null;
    this.arcMark.visible = !!landed && !!floor && floor.ny > 0.7;
    if (landed && floor)
      this.arcMark.position.set(landed.x, landed.y + 0.1 - floor.t + 0.015, landed.z);
  }

  private throwBall(probe: ToolProbe, power: number): void {
    const from = this.launchPoint(probe, _w);
    this.ball = tossBall(
      { x: from.x, y: from.y, z: from.z },
      probe.dir,
      throwSpeed(power),
      THROW_LIFT,
    );
    this.ballLevel = probe.level;
    this.ballAge = 0;
    this.ballBounces = 0;
    this.recall = null;
    // a snowball when it snows outdoors, the toy ball otherwise (a ball lying out keeps the look it
    // was thrown with)
    if (!this.ballObj || this.ballIsSnow !== this.snowy) {
      this.ballObj?.removeFromParent();
      this.ballObj = ballMesh(this.snowy);
      this.ballIsSnow = this.snowy;
    }
    this.host.root.add(this.ballObj);
    this.ballObj.position.copy(from);
    this.view.trigger(0.3);
    this.uses.ball++;
    this.host.sfx.play('whoosh', 0.35 + 0.5 * power, 0, 0.8 + power * 0.5);
  }

  private startRecall(): void {
    if (!this.ball) {
      this.state = catchBall(this.state);
      return;
    }
    this.recall = { from: new Vector3(this.ball.x, this.ball.y, this.ball.z), t: 0 };
    this.ball.resting = true;
    this.uses.recalls++;
    this.host.sfx.play('whoosh', 0.5, 0, 1.2);
  }

  private stepBall(dt: number, probe: ToolProbe): void {
    const b = this.ball;
    const obj = this.ballObj;
    if (!b || !obj) return;
    if (this.recall) {
      // called back: a soft hop up and into the hands
      const r = this.recall;
      r.t = Math.min(1, r.t + dt / (probe.reduced ? 0.2 : RECALL_S));
      this.launchPoint(probe, _hand);
      const t = r.t;
      const e = t * t * (3 - 2 * t);
      _v.lerpVectors(r.from, _hand, e);
      _v.y += Math.sin(t * Math.PI) * Math.min(1.2, 0.3 + r.from.distanceTo(_hand) * 0.15);
      obj.position.copy(_v);
      b.x = _v.x;
      b.y = _v.y;
      b.z = _v.z;
      if (r.t >= 1) {
        this.pickUpBall();
        this.say('Back in your hand.');
      }
      return;
    }
    if (!b.resting) {
      this.ballAge += dt;
      const bounces = stepBall(b, dt, this.worldRay);
      for (const s of bounces) {
        this.ballBounces++;
        this.host.sfx.play('bounce', Math.min(1, s / 5));
        if (s > 2.5 && !probe.reduced)
          this.host.effects.puff(
            b.x,
            b.y,
            b.z,
            this.ballIsSnow ? 5 : 2,
            this.ballIsSnow ? '#FFFFFF' : '#F4EEE6',
            0.18 + Math.min(0.25, s * 0.03),
          );
      }
      obj.position.set(b.x, b.y, b.z);
      const mesh = obj.children[0];
      if (mesh) {
        _v.set(b.ax, 0, b.az);
        mesh.setRotationFromAxisAngle(_v, b.roll);
      }
      // caught on the way back: it came back to the hands after flying a moment
      if (this.ballAge > 0.35 && (this.ballBounces > 0 || this.ballAge > 0.9)) {
        this.launchPoint(probe, _hand);
        const d = Math.hypot(b.x - _hand.x, b.y - _hand.y, b.z - _hand.z);
        if (d < CATCH_REACH && probe.walking) {
          const n = this.ballBounces;
          this.uses.catches++;
          this.pickUpBall();
          this.say(n === 0 ? 'Caught it!' : `Nice catch! Off ${n} bounce${n === 1 ? '' : 's'}.`);
          return;
        }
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
      filter: this.state.filter,
      photoMode: this.state.photoMode,
      ballOut: this.state.ballOut,
      charge: chargeLevel(this.state),
      ball: this.ball
        ? {
            x: this.ball.x,
            y: this.ball.y,
            z: this.ball.z,
            resting: this.ball.resting,
            bounces: this.ballBounces,
            recalling: !!this.recall,
          }
        : null,
      bubbles: this.bubbles.length,
      popLog: this.popLog,
      arc: this.arc.visible,
      uses: this.uses,
      photos: this.album.photos.length,
      note: this.noteText?.text ?? null,
    };
  }

  dispose(): void {
    this.ballObj?.removeFromParent();
    for (const { mesh } of this.bubbles) mesh.removeFromParent();
    this.bubbles.length = 0;
    this.arc.removeFromParent();
    this.primer.removeFromParent();
    this.view.dispose();
    this.film.dispose();
    this.bubbleGeo.dispose();
    this.dotGeo.dispose();
    this.listeners.clear();
  }
}
