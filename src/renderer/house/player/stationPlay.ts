// What E does at a leisure station, for the player (Crew House)

import {
  Group,
  Mesh,
  MeshToonMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
  type Camera,
  type Object3D,
} from 'three';
import type { ActivityKind } from '@shared/home/activities';
import { PoolSim } from '../agents/poolSim';
import { basketball, book, cue, controller, paddle, wateringCan } from '../agents/props';
import { ItemFrame, ScreenGlow } from '../agents/runBase';
import type { Prop } from '../agents/props';
import type { Effects } from '../toys/Effects';
import { capHeldBright } from '../toys/heldBright';
import { cuppedHand, fist } from '../toys/handModel';
import type { ToySfx } from '../toys/toySfx';

// The activity kinds the player can play (the catalog's stations); anything else shows no prompt.
export const PLAYABLE: readonly ActivityKind[] = [
  'basketball',
  'pool',
  'pingpong',
  'arcade',
  'console',
  'reading',
  'garden',
  'swim',
  'sunbathe',
];

export function canPlay(kind: string | undefined): kind is ActivityKind {
  return !!kind && (PLAYABLE as readonly string[]).includes(kind);
}

// The prompt each station shows (the verb the user reads before pressing E).
export const STATION_PROMPTS: Readonly<Record<string, string>> = {
  pool: 'Play pool',
  pingpong: 'Play ping-pong',
  arcade: 'Play arcade',
  console: 'Play console',
  reading: 'Read',
  basketball: 'Shoot hoops',
  garden: 'Tend the garden',
  swim: 'Swim',
  sunbathe: 'Sunbathe',
};

export function roll(seed: number, n: number): number {
  let h = (seed ^ Math.imul(n + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function shotMade(seed: number, n: number): boolean {
  if (n >= 2 && !shotMadeRaw(seed, n - 1) && !shotMadeRaw(seed, n - 2)) return true;
  return shotMadeRaw(seed, n);
}
function shotMadeRaw(seed: number, n: number): boolean {
  return roll(seed, n) < 0.52;
}

export function arcPoint(a: Vector3, b: Vector3, peak: number, k: number, out: Vector3): Vector3 {
  out.lerpVectors(a, b, k);
  out.y += 4 * peak * k * (1 - k);
  return out;
}

export function rallyLength(seed: number, n: number): number {
  return 2 + Math.floor(roll(seed, n + 40) * 3);
}

export interface PlayPoint {
  x: number;
  y: number;
  z: number;
}

export interface PlaySetup {
  kind: ActivityKind;
  /** Where the player stands, the floor under them and which way they face (world metres, radians */
  x: number;
  z: number;
  floorY: number;
  yaw: number;
  points: Record<string, PlayPoint>;
  // makes the shots and the scores come out the same way for the same visit.
  seed: number;
  /** The station's own model (its balls, its screen are nodes that move), when it has one */
  model?: { group: Object3D; root: Object3D } | null;
}

export interface CameraOffset {
  dx: number;
  dy: number;
  dz: number;
  pitch: number;
}

const X = new Vector3(1, 0, 0);
const Z = new Vector3(0, 0, 1);
const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();

interface Flyer {
  obj: Object3D;
  from: Vector3;
  to: Vector3;
  peak: number;
  t: number;
  dur: number;
  free: boolean;
  v: Vector3;
  floor: number;
  r: number;
  bounces: number;
  rest: number;
  onLand?: () => void;
  onBounce?: () => void;
  spin: number;
}

interface HeldSpec {
  prop: () => Prop;
  at: [number, number, number];
  rot: [number, number, number];
  scale: number;
  // Grip positions (in the prop's own frame) where a hand goes.
  hands: [number, number, number][];
  cupped?: number;
}

const HELD: Partial<Record<ActivityKind, HeldSpec>> = {
  basketball: {
    prop: basketball,
    at: [0.2, -0.3, -0.5],
    rot: [0, 0, 0],
    scale: 1,
    hands: [],
    cupped: 0.12,
  },
  pool: {
    prop: cue,
    at: [0.26, -0.24, -0.2],
    rot: [0.18, Math.PI + 0.12, 0],
    scale: 1,
    hands: [[0, 0.02, 0.1]],
  },
  pingpong: {
    prop: paddle,
    at: [0.22, -0.22, -0.5],
    rot: [-0.55, 0, -0.2],
    scale: 1.2,
    hands: [[0, -0.01, 0]],
  },
  console: {
    prop: controller,
    at: [0, -0.2, -0.38],
    rot: [0.45, Math.PI, 0],
    scale: 1.6,
    hands: [
      [0.054, -0.02, -0.05],
      [-0.054, -0.02, -0.05],
    ],
  },
  reading: {
    prop: book,
    at: [0, -0.2, -0.46],
    rot: [0, 0, 0],
    scale: 1.15,
    hands: [
      [0.14, -0.02, -0.07],
      [-0.14, -0.02, -0.07],
    ],
  },
  garden: {
    prop: wateringCan,
    at: [0.24, -0.34, -0.5],
    rot: [0.12, Math.PI, 0],
    scale: 1.3,
    hands: [[0, 0.17, -0.075]],
  },
};

const SCORES = ['1,240', '3,870', '5,120', '7,640', '9,980', '12,300'];

interface PoolState {
  sim: PoolSim;
  nodes: (Object3D | null)[];
  group: Object3D;
  baseY: number;
  rack0: { x: number; z: number }[];
  phase: 'racked' | 'open' | 'cleared';
  rolling: boolean;
  t: number;
  before: number;
  breaking: boolean;
}

const TV_SCREEN = { x: -0.06, y: 1.0, z: -0.9082, w: 0.92, h: 0.52 };
const CABINET_SCREEN = { x: 0, y: 1.2422, z: 0.1717, w: 0.56, h: 0.44, tilt: 0.26 };

export class StationPlay {
  private setup: PlaySetup | null = null;
  private held: Group | null = null;
  private heldProp: Prop | null = null;
  private cam: Camera | null = null;
  private readonly flyers: Flyer[] = [];
  private clock = 0;
  private busy = 0;
  private swingT = -1;
  private count = 0;
  private score = '';
  private note = '';
  private rally = { left: 0, n: 0 };
  private readonly queue: { at: number; run: () => void }[] = [];
  private mug = 0;
  private pool: PoolState | null = null;
  private screen: ScreenGlow | null = null;
  private gameUntil = 0;
  // What the camera should add this frame.
  readonly offset: CameraOffset = { dx: 0, dy: 0, dz: 0, pitch: 0 };
  reduced = false;
  readonly log: string[] = [];

  constructor(
    private readonly root: Object3D,
    private readonly fx: Effects,
    private readonly sfx: ToySfx,
  ) {}

  get active(): boolean {
    return this.setup !== null;
  }

  get kind(): ActivityKind | null {
    return this.setup?.kind ?? null;
  }

  // The prompt line while playing: what a click does and what E does.
  get prompt(): { key: string; text: string } | null {
    const s = this.setup;
    if (!s) return null;
    // while a game runs there is nothing to click: it says what is happening, the coin comes back
    // when it is over
    if (s.kind === 'arcade' && this.gameUntil > this.clock) {
      return { key: 'E', text: `Playing · Score ${this.liveScore()} · E to stop` };
    }
    const v = this.clickVerb();
    if (!v) return { key: 'E', text: this.note ? `${this.note} · Get up` : 'Get up' };
    // what the click does now, then how it is going
    return { key: 'Click', text: `${v}${this.note ? ` · ${this.note}` : ''} · E to stop` };
  }

  /** The sentence a click completes right now ("Break the rack", "Take a shot", "Rack the balls") */
  clickVerb(): string | null {
    const s = this.setup;
    if (!s) return null;
    switch (s.kind) {
      case 'basketball':
        return 'Shoot a hoop';
      case 'pool':
        return this.pool?.phase === 'open'
          ? 'Take a shot'
          : this.pool?.phase === 'cleared'
            ? 'Rack the balls'
            : 'Break the rack';
      case 'pingpong':
        return 'Serve the ball';
      case 'arcade':
        return this.count > 0 ? 'Drop in another coin' : 'Drop in a coin';
      case 'console':
        return 'Play the next level';
      case 'reading':
        return 'Turn the page';
      case 'garden':
        return 'Water the plants';
      case 'swim':
        return 'Kick and splash';
      default:
        return null;
    }
  }

  begin(setup: PlaySetup, camera: Camera): void {
    this.end();
    this.setup = setup;
    this.cam = camera;
    this.count = 0;
    this.score = '';
    this.note = '';
    this.busy = 0;
    this.swingT = -1;
    this.mug = 0;
    this.rally = { left: 0, n: 0 };
    this.log.length = 0;
    const spec = HELD[setup.kind];
    if (spec) this.hold(spec, camera);
    switch (setup.kind) {
      case 'swim':
        this.splash(setup.x, setup.floorY + 0.1, setup.z, 22);
        this.sfx.play('splash', 0.7);
        this.note = 'Floating';
        break;
      case 'sunbathe':
        this.note = 'Soaking up the sun';
        this.fx.sparkle(setup.x, setup.floorY + 1.1, setup.z, 10, 0.7);
        break;
      case 'pool':
        this.initPool(setup);
        break;
      case 'arcade':
      case 'console':
        this.initScreen(setup);
        break;
      default:
        break;
    }
    this.log.push(`begin:${setup.kind}`);
  }

  end(): void {
    this.screen?.dispose();
    this.screen = null;
    const attract = this.setup?.model?.group.getObjectByName('ArcadeAttract');
    if (attract) attract.visible = true;
    this.pool = null;
    this.gameUntil = 0;
    for (const f of this.flyers) f.obj.removeFromParent();
    this.flyers.length = 0;
    this.queue.length = 0;
    this.heldProp?.dispose();
    this.held?.removeFromParent();
    this.held = null;
    this.heldProp = null;
    this.setup = null;
    this.offset.dx = this.offset.dy = this.offset.dz = this.offset.pitch = 0;
  }

  private hold(spec: HeldSpec, camera: Camera): void {
    const g = new Group();
    g.name = 'StationHeld';
    const prop = spec.prop();
    prop.group.rotation.set(spec.rot[0], spec.rot[1], spec.rot[2]);
    if (prop.kind === 'book') {
      // the book stands up facing the reader: its page normal toward the eye, the top of the page
      // up
      prop.group.quaternion
        .setFromAxisAngle(Z, Math.PI)
        .multiply(new Quaternion().setFromAxisAngle(X, Math.PI / 2));
      prop.group.quaternion.premultiply(new Quaternion().setFromAxisAngle(X, -0.35));
    }
    prop.group.scale.setScalar(spec.scale);
    g.add(prop.group);
    // the hands: a fist on each grip (positions are the prop's own, scaled and turned with it)
    for (const h of spec.hands) {
      const hand = fist(new Vector3(h[0], h[1], h[2]));
      hand.scale.setScalar(1 / spec.scale);
      prop.group.add(hand);
    }
    if (spec.cupped) {
      const hand = cuppedHand(spec.cupped);
      hand.scale.setScalar(1 / spec.scale);
      prop.group.add(hand);
    }
    g.position.set(spec.at[0], spec.at[1], spec.at[2]);
    capHeldBright(g);
    this.held = g;
    this.heldProp = prop;
    if (camera.parent !== this.root) this.root.add(camera);
    camera.add(g);
  }

  /** A click. True when it did something (so the click is used up). */
  press(eye: Vector3, dir: Vector3): boolean {
    const s = this.setup;
    if (!s) return false;
    switch (s.kind) {
      case 'basketball':
        return this.shoot(eye, dir);
      case 'pool':
        return this.pool ? this.poolPress(dir) : this.poolBreak();
      case 'pingpong':
        return this.serve();
      case 'arcade':
        return this.coin(eye, dir);
      case 'console':
        return this.mash();
      case 'reading':
        return this.turnPage();
      case 'garden':
        return this.water();
      case 'swim':
        return this.kick();
      default:
        return false;
    }
  }

  private after(seconds: number, run: () => void): void {
    this.queue.push({ at: this.clock + seconds, run });
  }

  private ballMesh(radius: number, color: string): Mesh {
    const m = new Mesh(new SphereGeometry(radius, 14, 10), new MeshToonMaterial({ color }));
    m.userData.noAO = true;
    m.castShadow = true;
    this.root.add(m);
    return m;
  }

  private flyer(obj: Object3D, r: number, floor: number): Flyer {
    const f: Flyer = {
      obj,
      from: new Vector3(),
      to: new Vector3(),
      peak: 0,
      t: 0,
      dur: 1,
      free: false,
      v: new Vector3(),
      floor,
      r,
      bounces: 0,
      rest: 0,
      spin: 0,
    };
    this.flyers.push(f);
    return f;
  }

  private arc(f: Flyer, a: Vector3, b: Vector3, peak: number, dur: number): void {
    f.from.copy(a);
    f.to.copy(b);
    f.peak = peak;
    f.dur = dur;
    f.t = 0;
    f.free = false;
    f.obj.position.copy(a);
  }

  private shoot(eye: Vector3, dir: Vector3): boolean {
    const s = this.setup as PlaySetup;
    if (this.busy > 0) return false;
    const hoop = s.points.rebound;
    const rimY = s.points.rim?.y ?? s.floorY + 2.3;
    const rim = hoop
      ? _a.set(hoop.x, rimY, hoop.z)
      : _a.set(eye.x + dir.x * 4, rimY, eye.z + dir.z * 4);
    const to = new Vector3().copy(rim);
    const n = this.count++;
    const made = shotMade(s.seed, n);
    if (!made) {
      const a = roll(s.seed, n + 7) * Math.PI * 2;
      to.x += Math.cos(a) * 0.3;
      to.z += Math.sin(a) * 0.3;
    }
    const from = new Vector3(eye.x + dir.x * 0.4, eye.y - 0.3, eye.z + dir.z * 0.4);
    const ball = this.ballMesh(0.12, '#F08A5D');
    const fl = this.flyer(ball, 0.12, s.floorY);
    const dist = from.distanceTo(to);
    this.arc(fl, from, to, Math.max(0.9, 0.45 + dist * 0.18), Math.min(1.5, 0.7 + dist * 0.1));
    fl.spin = 7;
    this.sfx.play('toss', 0.7);
    if (this.held) this.held.visible = false;
    this.busy = 99;
    const startFall = (): void => {
      fl.free = true;
      fl.bounces = 0;
      if (made) {
        fl.v.set(0, -1.1, 0);
        this.fx.sparkle(rim.x, rim.y - 0.1, rim.z, 14, 0.25);
        this.sfx.play('sparkle', 0.8);
        this.note = `Swish! ${this.madeCount(true)} of ${this.count}`;
      } else {
        const out = _b.set(to.x - rim.x, 0, to.z - rim.z).normalize();
        fl.v.set(out.x * 1.6, 2.2, out.z * 1.6);
        this.sfx.play('bounce', 0.8);
        this.fx.puff(to.x, to.y, to.z, 2, '#FFF1D6', 0.25);
        this.note = `Off the rim. ${this.madeCount(false)} of ${this.count}`;
      }
      this.log.push(made ? 'shot:made' : 'shot:miss');
      fl.onBounce = () => this.sfx.play('bounce', 0.5);
    };
    fl.onLand = startFall;
    return true;
  }

  private made = 0;
  private madeCount(add: boolean): number {
    if (this.count <= 1 && add) this.made = 0;
    if (add) this.made++;
    return this.made;
  }

  private poolBreak(): boolean {
    const s = this.setup as PlaySetup;
    if (this.busy > 0) return false;
    this.busy = 2.6;
    this.swingT = 0;
    const rack = s.points.rack;
    const fwdX = Math.sin(s.yaw);
    const fwdZ = Math.cos(s.yaw);
    const y = (rack?.y ?? s.floorY + 0.9) + 0.03;
    const target = rack ? _a.set(rack.x, y, rack.z) : _a.set(s.x + fwdX * 1.6, y, s.z + fwdZ * 1.6);
    const to = target.clone();
    const from = new Vector3(s.x + fwdX * 0.5, y, s.z + fwdZ * 0.5);
    this.after(0.2, () => {
      const cueBall = this.ballMesh(0.03, '#FFFDF6');
      const fl = this.flyer(cueBall, 0.03, y);
      this.arc(fl, from, to, 0, 0.75);
      this.sfx.play('click', 0.9);
      fl.onLand = () => {
        fl.obj.removeFromParent();
        this.sfx.play('click', 1);
        this.fx.puff(to.x, to.y + 0.05, to.z, 3, '#FFFDF6', 0.18);
        this.fx.sparkle(to.x, to.y + 0.05, to.z, 10, 0.2);
        const down = 1 + Math.floor(roll(s.seed, this.count) * 3);
        const colors = ['#F28B82', '#E8C547', '#74B9E8', '#7CC9A2', '#8E9BEA', '#F6B26B'];
        for (let i = 0; i < 6; i++) {
          const b = this.ballMesh(0.03, colors[i] as string);
          const g = this.flyer(b, 0.03, y);
          g.from.copy(to);
          g.free = true;
          g.floor = y - 0.01;
          const a = (i / 6) * Math.PI * 2 + roll(s.seed, i) * 0.5;
          const sp = 0.7 + roll(s.seed, i + 10) * 0.9;
          g.v.set(Math.cos(a) * sp, 0.25, Math.sin(a) * sp);
          g.obj.position.copy(to);
          g.rest = 1.1;
        }
        this.count++;
        this.note = `Break! ${down} down`;
        this.log.push('break');
      };
    });
    return true;
  }

  private serve(): boolean {
    const s = this.setup as PlaySetup;
    if (this.busy > 0) return false;
    this.swingT = 0;
    this.sfx.play('whoosh', 0.5);
    const p0 = s.points.player_0;
    const p1 = s.points.player_1;
    const y = (s.points.serve?.y ?? p0?.y ?? s.floorY + 0.85) + 0.05;
    // "mine" is the end nearer the player
    let mine: PlayPoint | undefined = p0;
    let theirs: PlayPoint | undefined = p1;
    if (p0 && p1 && Math.hypot(p1.x - s.x, p1.z - s.z) < Math.hypot(p0.x - s.x, p0.z - s.z)) {
      mine = p1;
      theirs = p0;
    }
    const fwdX = Math.sin(s.yaw);
    const fwdZ = Math.cos(s.yaw);
    const me = new Vector3(mine?.x ?? s.x, y, mine?.z ?? s.z);
    const them = new Vector3(theirs?.x ?? s.x + fwdX * 2.2, y, theirs?.z ?? s.z + fwdZ * 2.2);
    const n = rallyLength(s.seed, this.rally.n++);
    this.busy = 99;
    const ball = this.ballMesh(0.022, '#FFFDF6');
    const fl = this.flyer(ball, 0.022, y);
    let hits = 0;
    const leg = (a: Vector3, b: Vector3): void => {
      // each leg: over the net, one bounce on the far half
      const mid = new Vector3().lerpVectors(a, b, 0.78);
      this.arc(fl, a.clone(), mid, 0.16, 0.34);
      fl.onLand = () => {
        this.sfx.play('click', 0.5);
        this.arc(fl, mid.clone(), b.clone(), 0.12, 0.2);
        fl.onLand = () => {
          hits++;
          this.sfx.play('click', 0.8);
          if (hits >= n) {
            fl.obj.removeFromParent();
            this.busy = 0;
            this.note = `Rally of ${hits}!`;
            this.log.push(`rally:${hits}`);
            return;
          }
          this.swingT = hits % 2 === 0 ? 0 : -1;
          leg(b.clone(), a.clone());
        };
      };
    };
    this.after(0.15, () => leg(me.clone(), them.clone()));
    return true;
  }

  /** The score climbing toward the one this game will end on */
  private liveScore(): string {
    const end = Number(this.score.replace(/,/g, '')) || 0;
    const k = Math.min(1, Math.max(0, 1 - (this.gameUntil - this.clock) / 9));
    return (Math.round((end * k) / 10) * 10).toLocaleString('en-US');
  }

  private coin(eye: Vector3, dir: Vector3): boolean {
    const s = this.setup as PlaySetup;
    if (this.busy > 0 || this.gameUntil > this.clock) return false;
    this.busy = 2.2;
    const slot = s.points.coin;
    const to = slot
      ? new Vector3(slot.x, slot.y + 0.05, slot.z)
      : new Vector3(s.x + Math.sin(s.yaw) * 0.6, s.floorY + 1.0, s.z + Math.cos(s.yaw) * 0.6);
    const from = new Vector3(eye.x + dir.x * 0.3, eye.y - 0.3, eye.z + dir.z * 0.3);
    const coin = this.ballMesh(0.025, '#F6D06F');
    coin.scale.set(1, 1, 0.25);
    const fl = this.flyer(coin, 0.025, s.floorY);
    this.arc(fl, from, to, 0.18, 0.4);
    fl.spin = 14;
    this.sfx.play('toss', 0.5);
    fl.onLand = () => {
      fl.obj.removeFromParent();
      this.sfx.play('click', 0.9);
      this.score = SCORES[Math.floor(roll(s.seed, this.count++) * SCORES.length)] ?? '1,240';
      const sx = to.x + Math.sin(s.yaw) * 0.1;
      const sz = to.z + Math.cos(s.yaw) * 0.1;
      this.fx.sparkle(sx, to.y + 0.55, sz, 18, 0.3);
      this.sfx.play('sparkle', 0.6);
      this.note = 'Coin in';
      this.gameUntil = this.clock + 9;
      this.showGame(true);
      this.log.push('coin');
    };
    return true;
  }

  private mash(): boolean {
    const s = this.setup as PlaySetup;
    if (this.busy > 0) return false;
    this.busy = 1.2;
    this.swingT = 0;
    this.sfx.play('click', 0.6);
    this.after(0.18, () => this.sfx.play('click', 0.6));
    this.after(0.34, () => this.sfx.play('click', 0.6));
    this.after(0.7, () => {
      const sx = s.x + Math.sin(s.yaw) * 1.5;
      const sz = s.z + Math.cos(s.yaw) * 1.5;
      this.fx.sparkle(sx, s.floorY + 1.1, sz, 22, 0.5);
      this.sfx.play('sparkle', 0.7);
      this.note = `Level ${1 + (this.count++ % 9)} cleared`;
      this.log.push('level');
    });
    return true;
  }

  private turnPage(): boolean {
    if (this.busy > 0) return false;
    this.busy = 0.9;
    this.swingT = 0;
    this.sfx.play('whoosh', 0.25);
    this.note = `Page ${12 + this.count++ * 2}`;
    this.log.push('page');
    return true;
  }

  private water(): boolean {
    const s = this.setup as PlaySetup;
    if (this.busy > 0) return false;
    this.busy = 3;
    this.swingT = 0;
    this.sfx.play('pour', 0.8);
    this.log.push('water');
    this.after(2.6, () => {
      this.fx.sparkle(
        s.x + Math.sin(s.yaw) * 1.1,
        s.floorY + 0.3,
        s.z + Math.cos(s.yaw) * 1.1,
        16,
        0.5,
      );
      this.sfx.play('sparkle', 0.5);
      this.note = `The plants perk up (${++this.count})`;
    });
    return true;
  }

  private kick(): boolean {
    const s = this.setup as PlaySetup;
    if (this.busy > 0) return false;
    this.busy = 1.2;
    this.swingT = 0;
    this.splash(s.x, s.floorY + 0.1, s.z, 26);
    this.sfx.play('splash', 0.8);
    this.note = 'Splash!';
    this.log.push('kick');
    return true;
  }

  private splash(x: number, y: number, z: number, n: number): void {
    this.fx.droplets(x, y, z, n, 2.4, y - 0.05);
    this.fx.puff(x, y, z, 3, '#DDEFFC', 0.3);
  }

  dev(): unknown {
    const p = this.pool;
    return {
      note: this.note,
      busy: this.busy,
      pool: p && {
        phase: p.phase,
        rolling: p.rolling,
        t: p.t,
        before: p.before,
        balls: p.sim.balls.map((b) => [+b.x.toFixed(2), +b.z.toFixed(2), b.alive ? 1 : 0]),
      },
    };
  }

  private initScreen(setup: PlaySetup): void {
    const m = setup.model;
    if (!m) return;
    const frame = new ItemFrame({ x: 0, y: 0, z: 0, yaw: 0 });
    if (setup.kind === 'console') {
      this.screen = new ScreenGlow(m.group, frame, TV_SCREEN, 'tv');
    } else {
      this.screen = new ScreenGlow(m.group, frame, CABINET_SCREEN, 'arcade');
      this.screen.mesh.visible = false;
    }
  }

  private showGame(on: boolean): void {
    if (this.screen) this.screen.mesh.visible = on;
    const attract = this.setup?.model?.group.getObjectByName('ArcadeAttract');
    if (attract) attract.visible = !on;
  }

  private updateScreen(dt: number, s: PlaySetup): void {
    if (!this.screen) return;
    if (s.kind === 'arcade' && this.gameUntil > 0 && this.clock >= this.gameUntil) {
      this.gameUntil = 0;
      this.note = `Game over · Score ${this.score}`;
      this.showGame(false);
    }
    this.screen.update(dt, s.kind === 'arcade' ? 6 : 4);
  }

  private initPool(setup: PlaySetup): void {
    const m = setup.model;
    if (!m) return;
    m.group.updateWorldMatrix(true, true);
    const nodes: (Object3D | null)[] = [];
    const pos: { x: number; z: number }[] = [];
    let baseY = 0.9;
    for (let i = 0; i < 16; i++) {
      const n = m.root.getObjectByName(`ball_${i}`) ?? null;
      nodes.push(n);
      if (n) {
        n.updateWorldMatrix(true, false);
        n.getWorldPosition(_a);
        m.group.worldToLocal(_a);
        pos.push({ x: _a.x, z: _a.z });
        if (i === 0) baseY = _a.y;
      } else pos.push({ x: -0.6 + (i % 4) * 0.1, z: -0.2 + Math.floor(i / 4) * 0.1 });
    }
    if (!nodes[0]) return;
    // the rack is the table's own
    const canon = [{ x: -0.6, z: 0 }, ...PoolSim.rack({ x: 0.55, z: 0 })];
    const rack0 = canon.map((c, i) => {
      const n = nodes[i];
      const rest = n?.userData.rest as Vector3 | undefined;
      if (!n?.parent || !rest) return c;
      _a.copy(rest);
      n.parent.updateWorldMatrix(true, false);
      n.parent.localToWorld(_a);
      m.group.worldToLocal(_a);
      return { x: _a.x, z: _a.z };
    });
    const sim = new PoolSim(pos);
    sim.balls.forEach((b, i) => {
      b.alive = nodes[i]?.visible !== false;
    });
    const cue0 = sim.balls[0];
    if (cue0 && !cue0.alive) {
      cue0.alive = true;
      cue0.x = (rack0[0] as { x: number }).x;
      cue0.z = (rack0[0] as { z: number }).z;
    }
    const obj = sim.balls.slice(1);
    const live = obj.filter((b) => b.alive).length;
    const racked = obj.every((b, i) => {
      const r = rack0[i + 1] as { x: number; z: number };
      return b.alive && Math.hypot(b.x - r.x, b.z - r.z) < 0.04;
    });
    this.pool = {
      sim,
      nodes,
      group: m.group,
      baseY,
      rack0,
      phase: live === 0 ? 'cleared' : racked ? 'racked' : 'open',
      rolling: false,
      t: 0,
      before: live,
      breaking: false,
    };
    this.placeBalls(this.pool);
  }

  private placeBalls(p: PoolState): void {
    p.group.updateWorldMatrix(true, false);
    p.sim.balls.forEach((b, i) => {
      const n = p.nodes[i];
      if (!n) return;
      n.visible = b.alive;
      if (!b.alive) return;
      _a.set(b.x, p.baseY, b.z);
      p.group.localToWorld(_a);
      const parent = n.parent;
      if (parent) {
        parent.updateWorldMatrix(true, false);
        parent.worldToLocal(_a);
      }
      n.position.copy(_a);
    });
  }

  private poolPress(dir: Vector3): boolean {
    const p = this.pool as PoolState;
    if (this.busy > 0 || p.rolling) return false;
    const balls = p.sim.balls;
    if (p.phase === 'cleared') {
      balls.forEach((b, i) => {
        const r = p.rack0[i] as { x: number; z: number };
        b.alive = true;
        b.x = r.x;
        b.z = r.z;
        b.vx = b.vz = 0;
      });
      p.phase = 'racked';
      this.placeBalls(p);
      this.sfx.play('click', 0.8);
      this.note = 'Racked';
      this.log.push('rack');
      return true;
    }
    const cue = balls[0] as { x: number; z: number };
    let ax: number;
    let az: number;
    if (p.phase === 'racked') {
      // the break goes at the middle of the rack
      const o = p.rack0.slice(1);
      ax = o.reduce((a, b) => a + b.x, 0) / o.length - cue.x;
      az = o.reduce((a, b) => a + b.z, 0) / o.length - cue.z;
    } else {
      // a shot goes where the user looks, along the table
      p.group.updateWorldMatrix(true, false);
      _a.set(cue.x, p.baseY, cue.z);
      p.group.localToWorld(_a);
      _b.copy(_a).addScaledVector(dir, 1);
      p.group.worldToLocal(_a);
      p.group.worldToLocal(_b);
      ax = _b.x - _a.x;
      az = _b.z - _a.z;
      if (Math.hypot(ax, az) < 0.3) {
        // looking straight down: the nearest ball
        let best = Infinity;
        for (let i = 1; i < balls.length; i++) {
          const b = balls[i] as { x: number; z: number; alive: boolean };
          const d = Math.hypot(b.x - cue.x, b.z - cue.z);
          if (b.alive && d < best) {
            best = d;
            ax = b.x - cue.x;
            az = b.z - cue.z;
          }
        }
      }
    }
    const len = Math.hypot(ax, az) || 1;
    const tx = cue.x + (ax / len) * 1.5;
    const tz = cue.z + (az / len) * 1.5;
    const speed = p.phase === 'racked' ? 4.6 : 2.6;
    p.breaking = p.phase === 'racked';
    p.phase = 'open';
    this.note = p.breaking ? 'Break!' : 'Rolling';
    p.before = balls.slice(1).filter((b) => b.alive).length;
    this.busy = 99;
    this.swingT = 0;
    this.sfx.play('whoosh', 0.35);
    this.after(0.26, () => {
      p.sim.strike(0, tx, tz, speed);
      p.rolling = true;
      p.t = 0;
      this.sfx.play('click', 1);
    });
    return true;
  }

  private updatePool(dt: number): void {
    const p = this.pool;
    if (!p || !p.rolling) return;
    p.t += dt;
    // small steps, so a fast ball does not tunnel through its neighbour
    const n = Math.max(1, Math.ceil(dt / 0.008));
    for (let i = 0; i < n; i++) p.sim.step(dt / n);
    this.placeBalls(p);
    if ((!p.sim.moving && p.t > 0.5) || p.t > 7) {
      p.rolling = false;
      this.busy = 0;
      const balls = p.sim.balls;
      balls.forEach((b) => {
        b.vx = b.vz = 0;
      });
      const left = balls.slice(1).filter((b) => b.alive).length;
      const down = p.before - left;
      const cue = balls[0] as { x: number; z: number; alive: boolean };
      let note: string;
      if (left === 0) {
        p.phase = 'cleared';
        note = 'Table cleared';
      } else {
        p.phase = 'open';
        const was = p.breaking ? 'After the break: ' : '';
        note = `${was}${down > 0 ? `${down} down` : 'none down'}, ${left} left`;
      }
      if (!cue.alive) {
        const r = p.rack0[0] as { x: number; z: number };
        cue.alive = true;
        cue.x = r.x;
        cue.z = r.z;
        note = `Scratch! ${note}`;
      }
      this.note = note;
      this.placeBalls(p);
      this.log.push(p.breaking ? 'break' : 'shot');
    }
  }

  update(dt: number, eye: Vector3): void {
    const s = this.setup;
    if (!s) return;
    this.clock += dt;
    if (this.busy > 0 && this.busy < 90) this.busy = Math.max(0, this.busy - dt);
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i] as { at: number; run: () => void };
      if (this.clock >= q.at) {
        this.queue.splice(i, 1);
        q.run();
      }
    }
    for (let i = this.flyers.length - 1; i >= 0; i--) {
      const f = this.flyers[i] as Flyer;
      if (this.stepFlyer(f, dt)) {
        f.obj.removeFromParent();
        this.disposeObj(f.obj);
        this.flyers.splice(i, 1);
      }
    }
    // the basketball comes back into the hands once the shot is over
    if (s.kind === 'basketball' && this.busy >= 90 && this.flyers.length === 0) {
      this.busy = 0;
      if (this.held) this.held.visible = true;
    }
    this.animateHeld(dt, s);
    this.animateCamera(s, eye);
    this.updateScreen(dt, s);
    this.updatePool(dt);
    // the mug beside the book steams
    if (s.kind === 'reading' && s.points.mug) {
      this.mug -= dt;
      if (this.mug <= 0) {
        this.mug = 0.7;
        this.fx.puff(s.points.mug.x, s.points.mug.y + 0.1, s.points.mug.z, 1, '#FFFFFF', 0.12);
      }
    }
    // the can's stream while it pours
    if (s.kind === 'garden' && this.busy > 0.4 && this.busy < 2.7 && this.cam) {
      const fwd = _a.set(Math.sin(s.yaw), 0, Math.cos(s.yaw));
      const sx = s.x + fwd.x * 0.55 + Math.cos(s.yaw) * 0.22;
      const sz = s.z + fwd.z * 0.55 - Math.sin(s.yaw) * 0.22;
      this.fx.pour(
        sx,
        s.floorY + 1.0,
        sz,
        s.x + fwd.x * 1.15,
        s.floorY + 0.25,
        s.z + fwd.z * 1.15,
        s.floorY,
      );
    }
  }

  private disposeObj(o: Object3D): void {
    const m = o as Mesh;
    if (m.isMesh) {
      m.geometry.dispose();
      (m.material as MeshToonMaterial).dispose();
    }
  }

  private stepFlyer(f: Flyer, dt: number): boolean {
    // (a ball that went to NaN would poison the depth the post effects read: it is simply dropped)
    if (!Number.isFinite(f.obj.position.x + f.obj.position.y + f.obj.position.z)) return true;
    if (!f.free) {
      f.t += dt / f.dur;
      const k = Math.min(1, f.t);
      arcPoint(f.from, f.to, f.peak, k, _c);
      f.obj.position.copy(_c);
      f.obj.rotation.x += f.spin * dt;
      if (k >= 1) {
        f.free = false;
        const cb = f.onLand;
        f.onLand = undefined;
        if (cb) cb();
        // the callback may start a new leg (t reset) or free fall; if it did nothing, the flyer is
        // done
        if (!f.free && f.t >= 1 && !f.onLand) return f.rest === 0;
      }
      return false;
    }
    f.v.y -= 9.8 * dt;
    f.obj.position.addScaledVector(f.v, dt);
    f.obj.rotation.x += f.spin * dt;
    if (f.obj.position.y < f.floor + f.r) {
      f.obj.position.y = f.floor + f.r;
      if (Math.abs(f.v.y) > 0.9) {
        f.v.y = -f.v.y * 0.5;
        f.v.x *= 0.8;
        f.v.z *= 0.8;
        f.bounces++;
        f.onBounce?.();
      } else {
        f.v.y = 0;
        f.v.x *= 1 - Math.min(1, dt * 3);
        f.v.z *= 1 - Math.min(1, dt * 3);
        if (f.rest === 0) f.rest = 0.9;
      }
    }
    if (f.rest > 0) {
      f.rest -= dt;
      if (f.rest <= 0) return true;
    }
    return false;
  }

  private animateHeld(dt: number, s: PlaySetup): void {
    const g = this.held;
    const spec = HELD[s.kind];
    if (!g || !spec) return;
    if (this.swingT >= 0) this.swingT += dt;
    const u = this.swingT < 0 ? 0 : this.swingT;
    const sway = this.reduced ? 0 : 1;
    const t = this.clock;
    let x = spec.at[0] + Math.sin(t * 1.3) * 0.003 * sway;
    let y = spec.at[1] + Math.sin(t * 1.7) * 0.004 * sway;
    let z = spec.at[2];
    let rx = 0;
    const rz = 0;
    switch (s.kind) {
      case 'pool': {
        // draw back, then the stroke
        const back = Math.min(1, u / 0.18);
        const thrust = u < 0.18 ? 0 : Math.min(1, (u - 0.18) / 0.08);
        const ret = Math.max(0, Math.min(1, (u - 0.3) / 0.3));
        const k = back * (1 - thrust) + thrust * (1 - ret) * -0.4;
        z += 0.12 * k;
        if (u > 0.7) this.swingT = -1;
        break;
      }
      case 'pingpong': {
        const k = u > 0 ? Math.sin(Math.min(1, u / 0.35) * Math.PI) : 0;
        rx -= 0.9 * k;
        z -= 0.1 * k;
        x -= 0.1 * k;
        if (u > 0.4) this.swingT = -1;
        break;
      }
      case 'console': {
        const k = u > 0 ? Math.abs(Math.sin(u * 22)) * Math.max(0, 1 - u / 1) : 0;
        y += 0.012 * k;
        rx += 0.05 * k;
        if (u > 1) this.swingT = -1;
        break;
      }
      case 'reading': {
        const right = this.heldProp?.pages?.right;
        if (right) {
          const k = u > 0 ? Math.sin(Math.min(1, u / 0.7) * Math.PI) : 0;
          right.rotation.z = 0.07 + k * 1.1;
          right.position.y = -0.002 + k * 0.05;
        }
        if (u > 0.8) this.swingT = -1;
        break;
      }
      case 'garden': {
        // tilt the spout down while it pours, and back
        const k = u > 0 ? Math.sin(Math.min(1, u / 2.8) * Math.PI) : 0;
        rx += 0.55 * Math.min(1, k * 2.2);
        z -= 0.05 * k;
        y += 0.05 * k;
        if (u > 2.9) this.swingT = -1;
        break;
      }
      default:
        break;
    }
    g.position.set(x, y, z);
    g.rotation.set(rx, 0, rz);
  }

  private animateCamera(s: PlaySetup, _eye: Vector3): void {
    const o = this.offset;
    o.dx = o.dy = o.dz = o.pitch = 0;
    if (this.reduced) return;
    const t = this.clock;
    if (s.kind === 'swim') {
      const kick = this.busy > 0 ? this.busy / 1.2 : 0;
      o.dy = -0.35 + Math.sin(t * 1.5) * (0.04 + 0.06 * kick);
      o.pitch = Math.sin(t * 1.1) * 0.025;
      o.dx = Math.sin(t * 0.9) * 0.02;
    } else if (s.kind === 'sunbathe') {
      // (the player lies back: the player module tips the view up at the sky; this is the
      // breathing)
      o.pitch = Math.sin(t * 0.7) * 0.012;
      o.dy = Math.sin(t * 0.9) * 0.006;
    }
  }

  dispose(): void {
    this.end();
  }
}
