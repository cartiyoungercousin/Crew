// One bot resident of the street (Crew House bot street)

import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Matrix4,
  Mesh,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import type { AgentConfig } from '@shared/agent';
import { botNameplate, type BotHouseDef, type BotResidentDef } from '@shared/home/bots';
import { loungerSlot, hoopRim, CORAL_DECK } from '@shared/house/botLots';
import { stepGuard, guardAt, type GuardInput, type GuardState } from '@shared/home/botsGuard';
import { bump, lerp, smooth, type Clip } from '../../office/character/clips';
import { toonMaterial } from '../../office/scene/style/toon';
import { HouseActor } from '../agents/HouseActor';
import type { Effects } from '../toys/Effects';
import { newBrain, stepBrain, type Brain, type BrainInput, type BrainOutput } from './botBrain';
import type { Coaster } from './Coaster';

export type Mode =
  | 'water'
  | 'hoops'
  | 'lounge'
  | 'coaster'
  | 'guard'
  | 'bonk'
  | 'walk'
  | 'roller'
  | 'spade'
  | 'flail'
  | 'down'
  | 'getup';

function configFor(def: BotResidentDef, accent: string, characterId: string): AgentConfig {
  return {
    id: def.id,
    name: botNameplate(def.name),
    role: '',
    color: accent,
    voice: null,
    voiceMuted: true,
    workspacePath: '',
    model: null,
    adapter: 'mock',
    permissionProfile: 'ask',
    characterId,
  };
}

function mesh(g: ConstructorParameters<typeof Mesh>[0], color: string, x = 0, y = 0, z = 0): Mesh {
  const m = new Mesh(g, toonMaterial(color));
  m.position.set(x, y, z);
  m.castShadow = true;
  m.userData.noAO = true;
  return m;
}

// A tool whose +y runs along the handle, its origin where the hand holds it.
function makeTool(kind: 'noodle' | 'roller' | 'spade' | 'can' | 'ball'): Group {
  const g = new Group();
  g.name = `BotTool:${kind}`;
  switch (kind) {
    case 'noodle': {
      const n = mesh(new CylinderGeometry(0.034, 0.034, 0.95, 10), '#F6A25B', 0, 0.3, 0);
      g.add(n);
      g.add(mesh(new SphereGeometry(0.034, 8, 6), '#F6A25B', 0, 0.775, 0));
      g.add(mesh(new CylinderGeometry(0.036, 0.036, 0.16, 10), '#EE8FB8', 0, -0.1, 0));
      break;
    }
    case 'roller': {
      g.add(mesh(new CylinderGeometry(0.014, 0.014, 0.32, 8), '#4A3B32', 0, 0.08, 0));
      g.add(mesh(new BoxGeometry(0.012, 0.012, 0.16), '#CFD3DC', 0, 0.25, 0.07));
      const r = mesh(new CylinderGeometry(0.045, 0.045, 0.2, 12), '#F6D06F', 0, 0.25, 0.14);
      r.rotation.x = Math.PI / 2;
      r.rotation.z = Math.PI / 2;
      g.add(r);
      break;
    }
    case 'spade': {
      g.add(mesh(new CylinderGeometry(0.016, 0.016, 0.62, 8), '#B98F62', 0, 0.2, 0));
      g.add(mesh(new TorusGeometry(0.035, 0.012, 6, 12), '#B98F62', 0, 0.52, 0));
      g.add(mesh(new BoxGeometry(0.16, 0.2, 0.014), '#9BA3B5', 0, -0.2, 0));
      break;
    }
    case 'can': {
      g.add(mesh(new CylinderGeometry(0.1, 0.1, 0.18, 12), '#6FB6D8', 0, 0, 0));
      const spout = mesh(new CylinderGeometry(0.014, 0.024, 0.3, 8), '#6FB6D8', 0, 0.06, 0.2);
      spout.rotation.x = Math.PI / 2 - 0.5;
      g.add(spout);
      g.add(mesh(new ConeGeometry(0.04, 0.05, 8), '#CFD3DC', 0, 0.2, 0.34));
      const h = mesh(new TorusGeometry(0.07, 0.012, 6, 12), '#4A8FB0', 0, 0.05, -0.1);
      h.rotation.y = Math.PI / 2;
      g.add(h);
      break;
    }
    case 'ball': {
      g.add(mesh(new SphereGeometry(0.12, 14, 10), '#F28B4A', 0, 0, 0));
      const a = mesh(new TorusGeometry(0.121, 0.008, 5, 20), '#4A3B32');
      const b = mesh(new TorusGeometry(0.121, 0.008, 5, 20), '#4A3B32');
      b.rotation.y = Math.PI / 2;
      g.add(a, b);
      break;
    }
  }
  return g;
}

const _hand = new Vector3();
const _elbow = new Vector3();
const _dir = new Vector3();
const _up = new Vector3(0, 1, 0);
const _w = new Vector3();
const _side = new Vector3();
const _fwd = new Vector3();
const _upv = new Vector3();
const _mat = new Matrix4();

export interface ResidentEnv {
  groundY: number;
  effects: Effects;
  coaster: Coaster | null;
  sound: (name: 'fix' | 'thud' | 'splash' | 'bonk' | 'hey', x: number, z: number) => void;
}

export class BotResident {
  readonly actor: HouseActor;
  brain: Brain;
  guard: GuardState | null = null;
  mode: Mode = 'water';
  text = '';
  private modeKey = '';
  private lastX = NaN;
  private lastZ = NaN;
  private clock = 0;
  private readonly tools = new Map<string, Group>();
  private ball: Group | null = null;
  private shot = {
    phase: 'dribble' as 'dribble' | 'wind' | 'fly' | 'rest',
    t: 0,
    made: true,
    n: 0,
  };
  private flyFrom = new Vector3();
  private flyTo = new Vector3();
  private dropAt = 0;
  private drip = 0;
  private lounger: { x: number; z: number; yaw: number } | null = null;
  private visible = true;
  private tool: Group | null = null;
  private toolKind = '';

  constructor(
    readonly def: BotResidentDef,
    readonly house: BotHouseDef,
    readonly characterId: string,
    private readonly parent: Group,
    labelLayer: HTMLElement,
    private readonly index: number,
  ) {
    this.actor = new HouseActor(
      def.id,
      configFor(def, house.accent, characterId),
      parent,
      labelLayer,
      {
        allow: () => undefined,
        deny: () => undefined,
        openInOffice: () => undefined,
      },
    );
    this.actor.label.setName(botNameplate(def.name));
    this.brain = newBrain(def.home);
    this.mode = def.activity === 'guard' ? 'guard' : def.activity;
    if (def.activity === 'lounge') {
      const l = CORAL_DECK.loungers[index === 0 ? 0 : 1] ?? CORAL_DECK.loungers[0];
      this.lounger = loungerSlot(l);
      this.brain = newBrain({
        x: this.lounger.x,
        z: this.lounger.z,
        yaw: (this.lounger.yaw * 180) / Math.PI,
      });
    }
    if (def.activity === 'guard') this.guard = guardAt(def.home.x, def.home.z, def.home.yaw);
    if (def.activity === 'hoops') {
      this.ball = makeTool('ball');
      parent.add(this.ball);
    }
    void this.actor.setCharacter(characterId);
    this.actor.onReady = () => this.actor.setVisible(this.visible);
    this.text = this.idleText();
    this.actor.label.setText(this.text);
  }

  private idleText(): string {
    switch (this.def.activity) {
      case 'water':
        return 'watering the flowers';
      case 'hoops':
        return 'shooting hoops';
      case 'lounge':
        return 'sunbathing';
      case 'coaster':
        return 'riding the coaster';
      case 'guard':
        return 'on guard';
    }
  }

  get isAnimal(): boolean {
    return this.actor.isAnimal;
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.actor.setVisible(v);
    if (this.ball) this.ball.visible = v;
    if (this.tool) this.tool.visible = v;
  }

  get x(): number {
    return this.brain.x;
  }
  get z(): number {
    return this.brain.z;
  }

  // The brain's phase for the guard's job: while he is chasing or bonking the guard machine owns
  // him.
  update(
    dt: number,
    input: BrainInput,
    env: ResidentEnv,
    guardInput: Omit<GuardInput, 'dt' | 'post'> | null,
  ): BrainOutput {
    this.clock += dt;
    const guard = this.guard;
    let guardKnock: ReturnType<typeof stepGuard>['knock'] = null;
    if (guard && guardInput) {
      if (this.brain.phase === 'activity') {
        const r = stepGuard(guard, { ...guardInput, dt, post: this.def.home });
        this.guard = r.state;
        guardKnock = r.knock;
        this.brain.x = r.state.x;
        this.brain.z = r.state.z;
        this.brain.yaw = r.state.yaw;
      } else {
        guard.x = this.brain.x;
        guard.z = this.brain.z;
        guard.phase = 'return';
      }
    }
    const out = stepBrain(this.brain, input);
    this.brain = out.state;
    if (guard && guardKnock) this.pendingKnock = guardKnock;
    this.drive(dt, env, out);
    return out;
  }

  pendingKnock: ReturnType<typeof stepGuard>['knock'] = null;

  private modeOf(): Mode {
    const b = this.brain;
    switch (b.phase) {
      case 'activity': {
        if (this.guard && (this.guard.phase === 'chase' || this.guard.phase === 'return'))
          return 'walk';
        if (this.guard && this.guard.phase === 'bonk') return 'bonk';
        return this.def.activity === 'guard' ? 'guard' : this.def.activity;
      }
      case 'goto':
      case 'return':
        return 'walk';
      case 'repair':
        return (b.trip[0]?.kind === 'hole' ? 'spade' : 'roller') as Mode;
      case 'tumble':
        return 'flail';
      case 'down':
        return 'down';
      case 'getup':
        return 'getup';
    }
  }

  private drive(dt: number, env: ResidentEnv, out: BrainOutput): void {
    const a = this.actor;
    const b = this.brain;
    const mode = this.modeOf();
    const y = env.groundY;
    if (out.cue === 'thump') env.sound('thud', b.x, b.z);
    if (b.say) {
      a.label.setText(b.say.text);
    } else {
      const t =
        mode === 'roller' || mode === 'spade'
          ? 'repairing'
          : mode === 'walk' && !this.guard
            ? 'on a job'
            : mode === 'walk'
              ? 'jogging over'
              : mode === 'bonk'
                ? 'bonk!'
                : this.idleText();
      if (t !== this.text) this.text = t;
      a.label.setText(this.text);
    }
    // placement
    const coaster = env.coaster;
    if (mode === 'coaster' && coaster) {
      this.rideCoaster(coaster);
    } else if (mode === 'lounge' && this.lounger) {
      a.place(this.lounger.x, y, this.lounger.z, this.lounger.yaw + (a.isAnimal ? Math.PI : 0));
      a.group.quaternion.setFromAxisAngle(_up, a.group.rotation.y);
    } else {
      a.place(b.x, y, b.z, b.yaw);
    }
    const moved = Number.isNaN(this.lastX) ? 0 : Math.hypot(b.x - this.lastX, b.z - this.lastZ);
    this.lastX = b.x;
    this.lastZ = b.z;
    const key = `${mode}`;
    if (key !== this.modeKey) {
      this.modeKey = key;
      this.mode = mode;
      this.enter(mode);
    }
    // a fall: the whole body tips back and lies on the lawn
    if (mode === 'flail' || mode === 'down' || mode === 'getup') {
      const k = smooth(b.fallen);
      a.setBodyPitch(-k * 1.5);
      a.setBodyOffset(0.1 * k, 0);
    }
    if (mode === 'walk') a.walked(moved, !!this.guard && this.guard.phase === 'chase');
    else a.walked(0, false);
    a.update(dt);
    a.afterPose(dt);
    a.finish(dt);
    this.updateTools(dt, env, mode);
  }

  private enter(mode: Mode): void {
    const a = this.actor;
    a.releaseHands(0.2);
    if (mode === 'lounge') {
      a.setStance(a.isAnimal ? 'sit' : 'lie', 0.5);
      a.playCustom(this.poseFor('lounge'), 0.3, a.lieRef());
      return;
    }
    if (mode === 'coaster') {
      a.setStance('sit', 0.4);
      a.playCustom(this.poseFor('coaster'), 0.3, a.lieRef());
      return;
    }
    a.setStance('stand');
    a.setBodyOffset(0, 0);
    if (mode === 'walk') {
      const run = !!this.guard && this.guard.phase === 'chase';
      const ref = run
        ? a.hasLibraryClip('Jog_Fwd_Loop')
          ? 'clip:Jog_Fwd_Loop'
          : 'run'
        : a.hasLibraryClip('Walk_Loop')
          ? 'clip:Walk_Loop'
          : 'walk';
      a.playRef(ref, 0.2);
      return;
    }
    a.playCustom(this.poseFor(mode));
  }

  private poseFor(mode: Mode): Clip {
    switch (mode) {
      case 'water':
        return (pose, t) => {
          const sway = Math.sin(t * 1.4);
          pose.rot('spine', 0.14 + sway * 0.02);
          pose.rot('head', 0.28, Math.sin(t * 0.7) * 0.2, 0);
          pose.arm('right', { down: 0.62, fwd: 0.95, elbow: 0.85, yaw: -0.15 });
          pose.arm('left', { down: 1.0, fwd: 0.25, elbow: 1.9, yaw: -0.4 });
          pose.hand('right', 0.8, 0.2);
        };
      case 'hoops':
        return (pose, t) => this.hoopsPose(pose, t);
      case 'lounge':
        return (pose, t) => {
          pose.rot('chest', Math.sin(t * 1.6) * 0.02);
          pose.rot('head', 0, 0.2, 0);
          pose.arm('left', { down: -0.9, fwd: 0.2, yaw: 0.6, elbow: 1.9, pronate: 0.2 });
          pose.arm('right', { down: 0.9, fwd: 0.6, yaw: 0.3, elbow: 1.3 });
          pose.leg('left', { flex: Math.sin(t * 0.9) * 0.08, knee: 0.05, out: 0.1 });
          pose.leg('right', { flex: 0.02, knee: 0.0, out: 0.1 });
        };
      case 'coaster':
        return (pose, t) => {
          const fast = smooth((this.coasterSpeed - 3.2) / 2.5);
          pose.leg('left', { flex: 1.3, knee: 1.4, out: 0.08 });
          pose.leg('right', { flex: 1.3, knee: 1.4, out: 0.08 });
          // hands on the bar, then both arms up on the drop
          const up = fast;
          pose.arm('left', {
            down: lerp(0.9, -2.6, up),
            fwd: lerp(0.9, 0.2, up),
            elbow: lerp(1.2, 0.2, up) + Math.sin(t * 9) * 0.05 * up,
          });
          pose.arm('right', {
            down: lerp(0.9, -2.6, up),
            fwd: lerp(0.9, 0.2, up),
            elbow: lerp(1.2, 0.2, up) + Math.sin(t * 9 + 1) * 0.05 * up,
          });
          pose.mouth = up * 0.8;
          pose.rot('head', 0, 0, Math.sin(t * 3) * 0.05);
        };
      case 'guard':
        return (pose, t) => {
          // arms folded, a slow look left and right
          pose.rot('head', 0.02, Math.sin(t * 0.45) * 0.55, 0);
          pose.arm('left', { down: 1.0, fwd: 1.0, elbow: 2.0, yaw: -0.6 });
          pose.arm('right', { down: 1.0, fwd: 1.0, elbow: 2.0, yaw: 0.6 });
          pose.hips.y = Math.sin(t * 1.2) * 0.004;
        };
      case 'bonk':
        return (pose, t) => {
          // the noodle: wind up over the shoulder, then a flat swing across
          const k = Math.min(1, t / 0.6);
          const wind = bump(k, 0, 0.4, 0.3);
          const swing = smooth((k - 0.35) / 0.25) * (1 - smooth((k - 0.7) / 0.3));
          pose.rot('spine', 0, lerp(0, -0.6, wind) + swing * 1.0, 0);
          pose.arm('right', {
            down: lerp(0.4, -1.2, wind) + swing * 1.1,
            fwd: lerp(0.4, 0.2, wind) + swing * 0.9,
            elbow: 0.5,
            yaw: lerp(0, 0.5, wind) - swing * 1.2,
          });
          pose.arm('left', { down: 1.0, fwd: 0.5, elbow: 1.4 });
          pose.hand('right', 0.9, 0.2);
        };
      case 'roller':
        return (pose, t) => {
          // a wide up-and-down sweep of the roller on the wall
          const s = Math.sin(t * 3.2);
          pose.rot('spine', 0.05, 0, 0);
          pose.rot('head', -0.1, 0, 0);
          pose.arm('right', {
            down: lerp(-0.2, -0.85, (s + 1) / 2),
            fwd: 1.25,
            elbow: lerp(0.9, 0.35, (s + 1) / 2),
          });
          pose.arm('left', { down: 1.05, fwd: 0.3, elbow: 1.7, yaw: -0.4 });
          pose.hand('right', 0.9, 0.2);
        };
      case 'spade':
        return (pose, t) => {
          // bend, scoop, tip: the lawn goes back where it came from
          const c = (Math.sin(t * 2.6) + 1) / 2;
          pose.rot('spine', 0.3 + c * 0.18, 0, 0);
          pose.rot('head', 0.2, 0, 0);
          pose.hips.z = 0.0;
          pose.arm('right', { down: 0.5, fwd: lerp(0.9, 1.3, c), elbow: 0.5 });
          pose.arm('left', { down: 0.55, fwd: lerp(0.8, 1.2, c), elbow: 0.7 });
          pose.hand('right', 0.9, 0.2);
          pose.hand('left', 0.9, 0.2);
        };
      case 'flail':
        return (pose, t) => {
          // arms windmilling as the body goes over
          const w = Math.sin(t * 17);
          pose.arm('left', { down: -1.6 + w * 0.5, fwd: 0.3, elbow: 0.3 });
          pose.arm('right', { down: -1.6 - w * 0.5, fwd: 0.3, elbow: 0.3 });
          pose.leg('left', { flex: 0.5 + w * 0.2, knee: 0.4 });
          pose.leg('right', { flex: 0.3 - w * 0.2, knee: 0.2 });
          pose.mouth = 0.7;
        };
      case 'down':
        return (pose, t) => {
          // flat out, a little dazed: a hand to the forehead, one foot wiggling
          pose.arm('left', { down: 0.5, fwd: 1.4, elbow: 1.8 });
          pose.arm('right', { down: 1.2, fwd: 0.2, elbow: 0.3 });
          pose.leg('left', { flex: Math.sin(t * 4) * 0.12, out: 0.1 });
          pose.leg('right', { out: 0.1 });
          pose.rot('head', 0, Math.sin(t * 1.5) * 0.2, 0);
        };
      case 'getup':
        return (pose) => {
          pose.arm('left', { down: 0.9, fwd: 0.6, elbow: 1.2 });
          pose.arm('right', { down: 0.9, fwd: 0.6, elbow: 1.2 });
          pose.rot('spine', 0.25, 0, 0);
        };
      default:
        return (pose) => {
          pose.arm('left', { down: 1.35 });
          pose.arm('right', { down: 1.35 });
        };
    }
  }

  private hoopsPose(pose: Parameters<Clip>[0], t: number): void {
    const s = this.shot;
    if (s.phase === 'dribble') {
      const b = Math.sin(this.clock * 9.5);
      pose.rot('spine', 0.1, 0, 0);
      pose.arm('right', {
        down: lerp(0.35, 0.6, (b + 1) / 2),
        fwd: lerp(0.7, 1.1, (b + 1) / 2),
        elbow: lerp(0.6, 0.15, (b + 1) / 2),
      });
      pose.arm('left', { down: 1.0, fwd: 0.6, elbow: 1.4 });
      pose.hand('right', 0.45, 0.3);
    } else if (s.phase === 'wind') {
      const k = Math.min(1, s.t / 0.7);
      pose.rot('spine', lerp(0.1, -0.15, k), 0, 0);
      pose.arm('right', {
        down: lerp(0.5, -2.2, k),
        fwd: lerp(0.9, 0.5, k),
        elbow: lerp(1.2, 0.5, k),
      });
      pose.arm('left', {
        down: lerp(0.9, -2.0, k),
        fwd: lerp(0.6, 0.4, k),
        elbow: lerp(1.2, 0.8, k),
      });
      pose.leg('left', { flex: 0.02, knee: lerp(0, 0.25, k) });
      pose.leg('right', { flex: 0.02, knee: lerp(0, 0.25, k) });
    } else if (s.phase === 'fly') {
      // follow through
      pose.rot('spine', -0.1, 0, 0);
      pose.arm('right', { down: -2.4, fwd: 0.6, elbow: 0.2, wrist: 0.4 });
      pose.arm('left', { down: -2.2, fwd: 0.5, elbow: 0.4 });
    } else {
      pose.arm('right', { down: 1.0, fwd: 0.4, elbow: 0.6 });
      pose.arm('left', { down: 1.1, fwd: 0.3, elbow: 0.6 });
      pose.rot('head', 0.1, Math.sin(t) * 0.3, 0);
    }
  }

  private coasterSpeed = 0;

  private rideCoaster(coaster: Coaster): void {
    // the coaster's group sits in the lot frame with no turn of its own
    const f = coaster.seatFrame();
    this.coasterSpeed = coaster.track.speedAt(coaster.u);
    const a = this.actor;
    const at = coaster.group.position;
    _w.copy(f.p)
      .addScaledVector(f.up, coaster.seatLift() - 0.28)
      .add(at);
    a.group.position.copy(_w);
    // +y along the cart's up, +z along its heading
    _side.copy(f.side);
    _fwd.copy(f.t);
    _upv.copy(f.up);
    _mat.makeBasis(_side, _upv, _fwd);
    a.group.quaternion.setFromRotationMatrix(_mat);
  }

  private updateTools(dt: number, env: ResidentEnv, mode: Mode): void {
    const a = this.actor;
    const b = this.brain;
    // which tool is in the hand now
    let want: 'noodle' | 'roller' | 'spade' | 'can' | null = null;
    if (mode === 'guard' || mode === 'bonk' || (this.guard && mode === 'walk')) want = 'noodle';
    else if (mode === 'roller') want = 'roller';
    else if (mode === 'spade') want = 'spade';
    else if (mode === 'water') want = 'can';
    if (want !== this.toolKind) {
      this.tool?.removeFromParent();
      this.tool = null;
      this.toolKind = want ?? '';
      if (want) {
        let t = this.tools.get(want);
        if (!t) {
          t = makeTool(want);
          this.tools.set(want, t);
        }
        this.parent.add(t);
        this.tool = t;
      }
    }
    if (this.tool && a.ready) {
      const hand = a.armJoint('right', 'hand', _hand);
      const elbow = a.armJoint('right', 'lower', _elbow);
      if (hand && elbow) {
        this.parent.worldToLocal(_hand);
        this.parent.worldToLocal(_elbow);
        _dir.subVectors(_hand, _elbow).normalize();
        const tool = this.tool;
        tool.visible = this.visible;
        tool.position.copy(_hand);
        if (this.toolKind === 'can') {
          // the can hangs from the hand, its spout pointing along the body's heading and tipped to
          // pour
          tool.rotation.set(0, b.yaw, 0);
          tool.position.y -= 0.05;
          this.pour(env, tool);
        } else {
          tool.quaternion.setFromUnitVectors(_up, _dir);
          if (this.toolKind === 'noodle') tool.position.addScaledVector(_dir, -0.1);
        }
      }
    }
    // the hoops ball
    if (this.ball && this.def.activity === 'hoops') this.updateBall(dt, env, mode);
  }

  private pour(env: ResidentEnv, can: Group): void {
    this.drip -= 1 / 60;
    if (this.drip > 0) return;
    this.drip = 0.09;
    // the rose is 0.34 m along the can's z
    const p = new Vector3(0, 0.2, 0.34).applyEuler(can.rotation).add(can.position);
    this.parent.localToWorld(p);
    env.effects.droplets(p.x, p.y, p.z, 2, 0.8);
  }

  private updateBall(dt: number, env: ResidentEnv, mode: Mode): void {
    const ball = this.ball as Group;
    const a = this.actor;
    const s = this.shot;
    if (mode !== 'hoops') {
      s.phase = 'dribble';
      s.t = 0;
      ball.visible = false;
      return;
    }
    ball.visible = this.visible;
    const rim = hoopRim();
    s.t += dt;
    const hand = a.armJoint('right', 'hand', _hand);
    if (hand) this.parent.worldToLocal(_hand);
    const base = hand ? _hand.clone() : new Vector3(this.brain.x, env.groundY + 1, this.brain.z);
    if (s.phase === 'dribble') {
      // the ball bounces under the hand: down to the lawn and back
      const k = Math.abs(Math.sin(this.clock * 9.5));
      ball.position.set(base.x, lerp(env.groundY + 0.13, base.y - 0.1, 1 - k * k), base.z);
      if (s.t > 3.4) {
        s.phase = 'wind';
        s.t = 0;
      }
    } else if (s.phase === 'wind') {
      const k = Math.min(1, s.t / 0.7);
      ball.position.set(base.x, lerp(base.y, env.groundY + 2.0, k * k), base.z);
      if (s.t >= 0.7) {
        s.phase = 'fly';
        s.t = 0;
        s.n++;
        s.made = (s.n * 7 + this.index * 3) % 5 < 3;
        this.flyFrom.copy(ball.position);
        this.flyTo.set(rim.x, env.groundY + rim.y, rim.z);
      }
    } else if (s.phase === 'fly') {
      const T = 0.95;
      const k = Math.min(1, s.t / T);
      const x = lerp(this.flyFrom.x, this.flyTo.x, k);
      const z = lerp(this.flyFrom.z, this.flyTo.z, k);
      const arcTop = Math.max(this.flyFrom.y, this.flyTo.y) + 1.1;
      const y =
        lerp(this.flyFrom.y, this.flyTo.y, k) +
        Math.sin(k * Math.PI) * (arcTop - Math.max(this.flyFrom.y, this.flyTo.y));
      ball.position.set(x, y, z);
      if (k >= 1) {
        s.phase = 'rest';
        s.t = 0;
        this.dropAt = this.flyTo.y;
      }
    } else {
      // through the net and down (a miss clanks off to the side), a couple of bounces, then back
      // into the hand
      const g = 9.8;
      const t = s.t;
      const sideways = s.made ? 0 : 1.2;
      const y = Math.max(
        env.groundY + 0.12,
        this.dropAt - 0.5 * g * t * t * 0.55 + (s.made ? 0 : 1.2 * t),
      );
      ball.position.set(
        this.flyTo.x - t * (s.made ? 0.2 : 0.9) * 1.0,
        y,
        this.flyTo.z + t * sideways * 0.4,
      );
      if (y <= env.groundY + 0.13) {
        const bounce = Math.abs(Math.sin((t - 0.5) * 7)) * Math.max(0, 0.8 - (t - 0.5) * 0.5);
        ball.position.y = env.groundY + 0.12 + bounce * 0.5;
      }
      if (t > 2.4) {
        s.phase = 'dribble';
        s.t = 0;
      }
    }
  }

  dispose(): void {
    this.actor.dispose();
    for (const t of this.tools.values()) t.removeFromParent();
    this.ball?.removeFromParent();
  }
}

export { type Mode as ResidentMode };
