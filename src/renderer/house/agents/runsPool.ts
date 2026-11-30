// Pool (billiards) at the pool table (Crew House C7, fix2): two players take turns.

import { Vector3, type Object3D } from 'three';
import { rotateY } from '@shared/home/geometry';
import { base, lerp, smooth, type Clip } from '../../office/character/clips';
import type { Pose } from '../../office/character/pose';
import {
  blendPlacement,
  blendWeight,
  heldOrientation,
  lookAlong,
  placement,
} from '../../shared/anim/grip';
import { CUE_LEAN_GRIPS, PROP_GRIPS, lerpGrip, type GripSet } from './grips';
import { HeldProp, LocalSpace } from './handwork';
import { PoolSim } from './poolSim';
import { fwd, PI, type Run, type RunEnv } from './runBase';
import type { Prop } from './props';

const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _d = new Vector3();
const _up = new Vector3(0, 1, 0);

// How far either side of its straight-ahead a shooter will aim (radians)
const CONE = 0.75;

interface PoolGame {
  sim: PoolSim;
  nodes: (Object3D | null)[];
  baseY: number;
  turn: number;
  phase: 'wait' | 'aim' | 'stroke' | 'roll';
  t: number;
  frame: number;
  runs: PoolRun[];
  aim: { x: number; z: number };
  power: number;
  stroke: number;
  rack: { x: number; z: number };
}

export class PoolRun implements Run {
  readonly kind = 'pool';
  readonly index: number;
  private readonly game: PoolGame;
  private lean = 0;
  private shift = 0;
  private twist = 0;
  private age = 0;
  private readonly space: LocalSpace;
  private readonly held: HeldProp;
  private readonly rest = placement();
  private readonly want = placement();
  private readonly cueNode: Object3D | null;
  private readonly aimPoint = new Vector3();
  private stool: Prop | null = null;
  private animalTapping = false;
  // The table's own frame turned into the actor's: +1 when the actor's right is the table's +x.
  private readonly rightSign: number;

  constructor(private readonly env: RunEnv) {
    env.actor.place(env.slot.x, env.frame.plan.y, env.slot.z, env.slot.yaw);
    env.actor.setStance('stand');
    const key = `pool:${env.station.uid}`;
    let game = env.shared.get(key) as PoolGame | undefined;
    if (!game) {
      game = PoolRun.makeGame(env);
      env.shared.set(key, game);
    }
    this.game = game;
    this.index = game.runs.length;
    game.runs.push(this);
    // The cue stands in the rack at the table's end
    this.cueNode = env.model?.root.getObjectByName(`cue_${this.index}`) ?? null;
    if (this.cueNode) {
      this.cueNode.updateWorldMatrix(true, false);
      this.rest.position.setFromMatrixPosition(this.cueNode.matrixWorld);
      this.cueNode.visible = false;
    } else {
      const f = fwd(env.slot.yaw);
      this.rest.position.set(env.slot.x + f.x * 0.3, 0, env.slot.z + f.z * 0.3);
    }
    this.rest.position.y = env.frame.plan.y + 0.02;
    // Upright: the butt on the floor, the tip up (z axis up).
    lookAlong(_a.set(0, 1, 0), _b.set(0, 0, 1), this.rest.quaternion);
    this.space = new LocalSpace(env.root, env.actor);
    this.held = new HeldProp(env.actor, 'cue', this.space, CUE_LEAN_GRIPS);
    this.held.setAt(this.rest);
    this.rightSign = Math.cos(env.slot.yaw - env.frame.yaw) < 0 ? 1 : -1;
    env.actor.playCustom((pose, t, p) => this.pose(pose, t, p), 0.3, 'proc:animal.sit');
    if (env.actor.isAnimal) this.seatAnimal();
  }

  /** The cat and the pug sit on a little stool at the rail with their front paws on the table */
  private seatAnimal(): void {
    const env = this.env;
    const f = fwd(env.slot.yaw);
    const x = env.slot.x + f.x * 0.12;
    const z = env.slot.z + f.z * 0.12;
    env.actor.setStance('sit', 0.5);
    env.actor.place(x, env.frame.plan.y, z, env.slot.yaw);
    this.stool = env.actor.prop('stool');
    env.root.add(this.stool.group);
    this.stool.group.position.set(x, env.frame.plan.y, z);
    this.stool.group.rotation.y = env.slot.yaw;
    // No cue for them: it stays in the rack.
    this.held.show(false);
    if (this.cueNode) this.cueNode.visible = true;
  }

  private static makeGame(env: RunEnv): PoolGame {
    const nodes: (Object3D | null)[] = [];
    const pos: { x: number; z: number }[] = [];
    let baseY = env.frame.plan.y + 0.9;
    for (let i = 0; i < 16; i++) {
      const n = env.model?.root.getObjectByName(`ball_${i}`) ?? null;
      nodes.push(n);
      if (n) {
        n.updateWorldMatrix(true, false);
        n.getWorldPosition(_a);
        env.model?.group.worldToLocal(_a);
        pos.push({ x: _a.x, z: _a.z });
        if (i === 0) baseY = env.frame.plan.y + _a.y;
      } else {
        pos.push({ x: -0.6 + (i % 4) * 0.1, z: -0.2 + Math.floor(i / 4) * 0.1 });
      }
    }
    const sim = new PoolSim(pos);
    return {
      sim,
      nodes,
      baseY,
      turn: 0,
      phase: 'wait',
      t: 0,
      frame: -1,
      runs: [],
      aim: { x: 1, z: 0 },
      power: 2,
      stroke: 0,
      rack: { x: 0.55, z: 0 },
    };
  }

  private get shooter(): PoolRun | undefined {
    const g = this.game;
    return g.runs[g.turn % Math.max(1, g.runs.length)];
  }

  private cueBall(): { x: number; z: number } {
    const b = this.game.sim.balls[0];
    return b ? { x: b.x, z: b.z } : { x: 0, z: 0 };
  }

  private facing(): { x: number; z: number } {
    const rel = this.env.slot.yaw - this.env.frame.yaw;
    return { x: Math.sin(rel), z: Math.cos(rel) };
  }

  /** Pick a shot the shooter can reach from where he stands */
  private chooseShot(): void {
    const g = this.game;
    const env = this.env;
    const cue = g.sim.balls[0] as { x: number; z: number; alive: boolean };
    const n = this.shooter?.facing() ?? { x: 0, z: -1 };
    let best = -1;
    let dist = Infinity;
    g.sim.balls.forEach((b, i) => {
      if (i === 0 || !b.alive) return;
      const dx = b.x - cue.x;
      const dz = b.z - cue.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.1) return;
      const ang = Math.acos(Math.max(-1, Math.min(1, (dx * n.x + dz * n.z) / d)));
      if (ang > CONE) return;
      if (d < dist) {
        dist = d;
        best = i;
      }
    });
    if (best >= 0) {
      const t = g.sim.balls[best] as { x: number; z: number };
      g.aim = {
        x: t.x + (env.rand() - 0.5) * 0.06,
        z: t.z + (env.rand() - 0.5) * 0.06,
      };
      g.power = 1.4 + env.rand() * 1.8;
    } else {
      // Nothing in front: a bank off the far cushion (or the table is cleared: rack again, then the
      // same)
      const live = g.sim.balls.some((b, i) => i > 0 && b.alive);
      if (!live) {
        const rack = PoolSim.rack(g.rack);
        rack.forEach((p, i) => {
          const b = g.sim.balls[i + 1];
          if (b) {
            b.alive = true;
            b.x = p.x;
            b.z = p.z;
            b.vx = b.vz = 0;
          }
        });
      }
      const side = (env.rand() - 0.5) * 0.7;
      g.aim = {
        x: cue.x + n.x * 1.4 + -n.z * side,
        z: cue.z + n.z * 1.4 + n.x * side,
      };
      g.power = 2.2 + env.rand() * 1.4;
    }
  }

  private advanceGame(dt: number): void {
    const g = this.game;
    g.t += dt;
    if (g.phase === 'wait') {
      if (g.t > 1.2) {
        const cue = g.sim.balls[0] as { x: number; z: number; alive: boolean };
        if (!cue.alive) {
          cue.alive = true;
          cue.x = -0.6;
          cue.z = 0;
        }
        this.chooseShot();
        g.phase = 'aim';
        g.t = 0;
      }
    } else if (g.phase === 'aim') {
      if (g.t > 2.0) {
        g.phase = 'stroke';
        g.t = 0;
        g.stroke = 0;
      }
    } else if (g.phase === 'stroke') {
      // Pull back for 0.45 s, thrust through for 0.14 s, strike.
      g.stroke = g.t < 0.45 ? -smooth(g.t / 0.45) : lerp(-1, 0.6, smooth((g.t - 0.45) / 0.14));
      if (g.t >= 0.59) {
        const cue = g.sim.balls[0];
        if (cue) g.sim.strike(0, g.aim.x, g.aim.z, g.power);
        g.phase = 'roll';
        g.t = 0;
      }
    } else {
      g.stroke = Math.max(0, g.stroke - dt * 2);
      g.sim.step(dt);
      if ((!g.sim.moving && g.t > 0.5) || g.t > 5) {
        g.phase = 'wait';
        g.t = 0;
        g.turn++;
      }
    }
    if (g.phase !== 'roll') g.sim.step(dt);
    // move the ball models
    g.sim.balls.forEach((b, i) => {
      const n = g.nodes[i];
      if (!n) return;
      n.visible = b.alive;
      if (!b.alive) return;
      this.env.frame.to(b.x, g.baseY - this.env.frame.plan.y, b.z, _a);
      const parent = n.parent;
      if (parent) {
        parent.updateWorldMatrix(true, false);
        this.env.root.localToWorld(_a);
        parent.worldToLocal(_a);
        n.position.copy(_a);
      }
    });
  }

  private get shooting(): boolean {
    return this.shooter === this && (this.game.phase === 'aim' || this.game.phase === 'stroke');
  }

  private pose(pose: Pose, t: number, p: Parameters<Clip>[2]): void {
    base(pose, p);
    const mine = this.shooter === this;
    const k = mine ? this.lean : 0;
    // The shooter: bent over the table, front knee bent, back leg straight, head low over the cue
    pose.leg('left', { flex: 0.1 + k * 0.6, knee: 0.1 + k * 0.5, out: 0.1 });
    pose.leg('right', { flex: -0.05 - k * 0.2, knee: 0.1, out: 0.12 });
    pose.hips.y = -k * 0.07;
    pose.hips.z = -k * 0.08;
    pose.rot('spine', 0.04 + k * 0.7);
    pose.rot('chest', 0.04 + k * 0.5);
    pose.rot('head', -k * 0.95 + Math.sin(t * 0.8) * 0.02, mine ? 0 : Math.sin(t * 0.5) * 0.18);
    pose.arm('right', {
      down: lerp(1.15, 0.75, k),
      fwd: lerp(0.5, 0.85, k),
      yaw: 0.15,
      elbow: lerp(0.9, 1.4, k),
      pronate: 0.5,
    });
    pose.arm('left', {
      down: lerp(1.1, 0.55, k),
      fwd: lerp(0.5, 1.1, k),
      yaw: -0.1,
      elbow: lerp(0.9, 0.5, k),
      pronate: 0.4,
    });
    const gripR = this.held.gripOf('right');
    const gripL = this.held.gripOf('left');
    pose.hand('right', gripR?.curl ?? 0.8, gripR?.thumb ?? 0.2);
    pose.hand('left', gripL?.curl ?? 0.5, gripL?.thumb ?? 0.2);
  }

  update(dt: number): void {
    this.age += dt;
    const g = this.game;
    const frame = this.env.tick();
    if (g.frame !== frame) {
      g.frame = frame;
      this.advanceGame(dt);
    }
    const mine = this.shooter === this;
    const aiming = this.shooting;
    this.lean += ((mine && aiming ? 1 : 0) - this.lean) * Math.min(1, dt * 3.5);
    // The shooter slides along the rail to stand beside the cue ball (a little to the left of the
    // line
    if (this.env.actor.isAnimal) {
      // Seated on its stool: it taps when it is its turn to aim, and otherwise sits and watches
      const tapping = mine && aiming;
      if (tapping !== this.animalTapping) {
        this.animalTapping = tapping;
        this.env.actor.playCustom(
          () => {},
          0.25,
          tapping ? 'proc:animal.typeSlow' : 'proc:animal.sit',
        );
      }
      return;
    }
    const slot = this.env.slot;
    const cue = this.cueBall();
    const wantShift =
      mine && aiming
        ? Math.max(-0.75, Math.min(0.75, cue.x - this.localX() - this.rightSign * 0.17))
        : 0;
    this.shift += (wantShift - this.shift) * Math.min(1, dt * 2.5);
    const aimYaw = this.aimYaw();
    let dyaw = aimYaw - slot.yaw;
    dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
    const wantTwist = mine && aiming ? Math.max(-0.5, Math.min(0.5, dyaw * 0.5)) : 0;
    this.twist += (wantTwist - this.twist) * Math.min(1, dt * 3);
    const f = fwd(slot.yaw);
    // Moving "along the table" is along the item's x axis
    const itemX = { x: Math.cos(this.env.frame.yaw), z: -Math.sin(this.env.frame.yaw) };
    const advance = this.lean * 0.12;
    const x = slot.x + itemX.x * this.shift + f.x * advance;
    const z = slot.z + itemX.z * this.shift + f.z * advance;
    this.env.actor.place(x, this.env.frame.plan.y, z, slot.yaw + this.twist);
  }

  private aimYaw(): number {
    const g = this.game;
    const b = this.cueBall();
    const dx = g.aim.x - b.x;
    const dz = g.aim.z - b.z;
    const w = this.env.frame.dir(dx, 0, dz, _d);
    return Math.atan2(w.x, w.z);
  }

  private localX(): number {
    // the slot's x in the table's frame.
    const dx = this.env.slot.x - this.env.frame.plan.x;
    const dz = this.env.slot.z - this.env.frame.plan.z;
    return rotateY(dx, dz, -this.env.frame.yaw).x;
  }

  post(): void {
    const env = this.env;
    const actor = env.actor;
    const g = this.game;
    const space = this.space;
    space.sync();
    if (actor.isAnimal) {
      const b = this.cueBall();
      actor.setFocus(
        space.toWorld(env.frame.to(b.x, g.baseY - env.frame.plan.y, b.z, this.aimPoint)),
        0.9,
      );
      return;
    }
    const frame = space.frame();
    const mine = this.shooter === this;
    const k = mine ? this.lean : 0;
    const e = smooth(k);
    const stand = placement();
    _a.set(0, 0, 0)
      .copy(actor.pos)
      .addScaledVector(frame.forward, 0.16)
      .addScaledVector(frame.left, -0.24);
    // `actor.pos` is in the level's frame, and so is the cue's parent: use it directly
    stand.position.copy(_a).setY(env.frame.plan.y + 0.02);
    heldOrientation(frame, PI / 2 - 0.06, 0, 0, stand.quaternion);
    // taking a shot: the tip a hair behind the cue ball, the line along the aim, the butt a little
    // raised.
    const aim = placement();
    const b = this.cueBall();
    const dx = g.aim.x - b.x;
    const dz = g.aim.z - b.z;
    const d = Math.hypot(dx, dz) || 1;
    const ux = dx / d;
    const uz = dz / d;
    const pull = g.phase === 'stroke' || g.phase === 'roll' ? g.stroke * 0.16 : 0;
    const ballY = g.baseY - env.frame.plan.y;
    const tip = env.frame.to(b.x - ux * (0.04 - pull), ballY + 0.005, b.z - uz * (0.04 - pull), _b);
    const dir = env.frame.dir(ux, 0, uz, _c).normalize();
    // The butt end is higher than the tip: about 7 degrees
    const along = _d.copy(dir).multiplyScalar(Math.cos(0.12)).setY(-Math.sin(0.12)).normalize();
    aim.position.copy(tip).addScaledVector(along, -1.41);
    lookAlong(along, _up, aim.quaternion);
    const lifted = smooth((this.age - 0.3) / 0.6);
    const restToStand = blendPlacement(this.rest, stand, lifted, placement());
    blendPlacement(restToStand, aim, e, this.want);
    // The hands slide along the cue as the stance is taken
    const gripSet: GripSet = {
      right: lerpGrip(CUE_LEAN_GRIPS.right, PROP_GRIPS.cue.right!, e),
      left: lerpGrip(CUE_LEAN_GRIPS.left, PROP_GRIPS.cue.left!, e),
    };
    this.held.useGrips(gripSet);
    this.held.hold(this.want, blendWeight(this.age, 0.3));
    const ball = env.frame.to(b.x, ballY, b.z, this.aimPoint);
    actor.setFocus(space.toWorld(ball), 0.9);
  }

  stop(): void {
    const env = this.env;
    env.actor.releaseHands(0.3);
    env.actor.setFocus(null);
    env.actor.setBodyOffset(0, 0);
    const node = this.cueNode;
    env.actor.putDown('cue', this.rest, 0.4, () => {
      if (node) node.visible = true;
    });
    const g = this.game;
    g.runs = g.runs.filter((r) => r !== this);
    if (g.runs.length === 0) {
      env.model?.root.traverse((o) => {
        if (o.name.startsWith('ball_')) o.visible = true;
      });
      env.shared.delete(`pool:${env.station.uid}`);
    }
  }
}
