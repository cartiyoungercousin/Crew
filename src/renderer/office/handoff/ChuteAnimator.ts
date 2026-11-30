import { Vector3, type Object3D } from 'three';
import type { Handoff, HandoffStatus } from '@shared/handoff';
import type { CharacterActor } from '../character/CharacterActor';
import { FolderProp } from '../character/folder';
import type { Placement } from '../scene/deskLayout';
import type { DeskTray } from '../scene/DeskTray';
import type { Carrier } from './HandoffAnimator';

export interface MailSlotSpot {
  spot: Placement;
  /** The slot itself, in world coordinates */
  point: Vector3;
}

export interface ChuteEnv {
  scene: Object3D;
  actors: ReadonlyMap<string, CharacterActor>;
  trays: ReadonlyMap<string, DeskTray>;
  mail(): MailSlotSpot | null;
  arrived(handoffId: string): void;
  // What main says about this handoff now.
  statusOf(handoffId: string): HandoffStatus | undefined;
}

type Phase = 'pickup' | 'run' | 'post' | 'wait' | 'emerge' | 'fly' | 'fade' | 'done';

interface Job {
  handoff: Handoff;
  kind: 'out' | 'in';
  actor: CharacterActor;
  phase: Phase;
  t: number;
  folder: FolderProp | null;
  from: Vector3;
  arrivedSent: boolean;
  released: boolean;
  dead: boolean;
}

const PICKUP_SECONDS = 0.6;
const POST_SECONDS = 0.6;
const WAIT_SECONDS = 0.35;
const EMERGE_SECONDS = 0.55;
const FLY_SECONDS = 0.6;
const FADE_SECONDS = 0.35;
const RUN_TIMEOUT = 25;
const EDGE = -Math.PI / 2;

const smooth = (x: number): number => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};

const _a = new Vector3();
const _floor = { x: 0, z: 0, yaw: 0 };

export class ChuteAnimator {
  private readonly pending: Job[] = [];
  private readonly running: Job[] = [];

  constructor(private readonly env: ChuteEnv) {}

  get activeCount(): number {
    return this.pending.length + this.running.length;
  }

  describe(): string[] {
    return this.running.map((j) => `chute:${j.kind}:${j.phase}`);
  }

  enqueue(handoff: Handoff): boolean {
    const sender = this.env.actors.get(handoff.from);
    const receiver = this.env.actors.get(handoff.to);
    if (sender && receiver) return false;
    const actor = sender ?? receiver;
    if (!actor || !this.env.mail()) {
      this.env.arrived(handoff.id); // not in this room: nothing to draw
      return true;
    }
    this.pending.push({
      handoff,
      kind: sender ? 'out' : 'in',
      actor,
      phase: 'pickup',
      t: 0,
      folder: null,
      from: new Vector3(),
      arrivedSent: false,
      released: true,
      dead: false,
    });
    return true;
  }

  cancel(handoffId: string): void {
    const index = this.pending.findIndex((j) => j.handoff.id === handoffId);
    if (index >= 0) this.pending.splice(index, 1);
    const job = this.running.find((j) => j.handoff.id === handoffId);
    if (job) {
      job.arrivedSent = true; // cancelled: nothing is arriving
      this.finish(job, false);
    }
  }

  owns(handoffId: string): boolean {
    return [...this.pending, ...this.running].some((j) => j.handoff.id === handoffId);
  }

  // The room is about to be rebuilt: end every job at once, the folders delivered.
  interrupt(): void {
    for (const job of [...this.running]) this.finish(job, true);
    for (const job of this.pending.splice(0)) this.sendArrived(job);
  }

  update(dt: number): void {
    for (let i = 0; i < this.pending.length; i++) {
      const job = this.pending[i];
      if (!job) continue;
      const status = this.env.statusOf(job.handoff.id);
      if (status !== 'carrying') {
        this.pending.splice(i--, 1);
        if (status !== 'cancelled') this.sendArrived(job);
        continue;
      }
      if (job.kind === 'out' && job.actor.taskActive) continue;
      this.pending.splice(i--, 1);
      this.start(job);
    }
    for (const job of [...this.running]) if (!job.dead) this.step(job, dt);
  }

  private start(job: Job): void {
    const mail = this.env.mail();
    if (!mail) {
      this.finish(job, true);
      return;
    }
    const folder = new FolderProp(job.handoff.color, job.handoff.title);
    folder.setScale(0.001);
    this.env.scene.add(folder.group);
    job.folder = folder;
    job.t = 0;
    if (job.kind === 'out') {
      job.actor.beginTask();
      job.released = false;
      job.actor.setCarrying(true);
      job.actor.cue('pickUp', 0.9);
      job.phase = 'pickup';
    } else {
      folder.group.position.copy(mail.point);
      folder.group.rotation.x = EDGE;
      job.phase = 'emerge';
    }
    this.running.push(job);
  }

  private step(job: Job, dt: number): void {
    job.t += dt;
    const mail = this.env.mail();
    const { actor, folder } = job;
    if (!mail || !folder) {
      this.finish(job, true);
      return;
    }
    switch (job.phase) {
      case 'pickup':
        folder.setScale(Math.max(0.001, Math.min(1, job.t / 0.4)));
        this.hold(job, actor);
        if (job.t >= PICKUP_SECONDS) {
          actor.taskGoTo(mail.spot);
          job.phase = 'run';
          job.t = 0;
        }
        return;
      case 'run':
        this.hold(job, actor);
        if ((job.t > 0.25 && !actor.moving) || job.t > RUN_TIMEOUT) {
          actor.taskFace(mail.spot.yaw);
          job.from.copy(folder.group.position);
          job.phase = 'post';
          job.t = 0;
        }
        return;
      case 'post': {
        // the folder turns on its edge and goes into the slot, shrinking.
        const k = Math.min(1, job.t / POST_SECONDS);
        const e = smooth(k);
        folder.group.position.lerpVectors(job.from, mail.point, e);
        folder.group.rotation.x = EDGE * e;
        folder.setScale(Math.max(0.05, 1 - 0.85 * e));
        if (k >= 1) {
          actor.setCarrying(false);
          folder.setScale(0.001);
          this.sendArrived(job); // through the slot: the workflow carries on
          job.phase = 'wait';
          job.t = 0;
        }
        return;
      }
      case 'wait':
        if (job.t >= WAIT_SECONDS) this.finish(job, false);
        return;
      case 'emerge': {
        // Out of the slot and onto the floor side of the wall, growing back to full size
        const k = Math.min(1, job.t / EMERGE_SECONDS);
        const e = smooth(k);
        folder.group.position.set(mail.point.x, mail.point.y - 0.05 * e, mail.point.z + 0.18 * e);
        folder.group.rotation.x = EDGE * (1 - e);
        folder.setScale(Math.max(0.05, 0.2 + 0.8 * e));
        if (k >= 1) {
          job.from.copy(folder.group.position);
          job.phase = 'fly';
          job.t = 0;
        }
        return;
      }
      case 'fly': {
        const k = Math.min(1, job.t / FLY_SECONDS);
        this.landing(job, _a);
        folder.group.position.lerpVectors(job.from, _a, smooth(k));
        folder.group.position.y += Math.sin(Math.PI * k) * 0.22;
        folder.group.rotation.x = 0;
        if (k >= 1) {
          actor.nod();
          this.sendArrived(job);
          job.phase = 'fade';
          job.t = 0;
        }
        return;
      }
      case 'fade': {
        const k = Math.min(1, job.t / FADE_SECONDS);
        this.landing(job, _a);
        folder.group.position.copy(_a);
        folder.setOpacity(1 - k);
        if (k >= 1) this.finish(job, false);
        return;
      }
      default:
        return;
    }
  }

  /** Where the folder lands: the receiver's tray, else the spot in front of it */
  private landing(job: Job, out: Vector3): Vector3 {
    const tray = this.env.trays.get(job.handoff.to);
    if (tray) return tray.landing(out);
    return job.actor.carryAnchor(out);
  }

  private hold(job: Job, who: Carrier): void {
    const folder = job.folder;
    if (!folder) return;
    who.carryAnchor(_a);
    who.floor(_floor);
    const bob = Math.abs(Math.sin(performance.now() * 0.012)) * (who.moving ? 0.025 : 0);
    folder.group.position.set(_a.x, _a.y + bob, _a.z);
    folder.group.rotation.y = _floor.yaw;
  }

  private sendArrived(job: Job): void {
    if (job.arrivedSent) return;
    job.arrivedSent = true;
    this.env.arrived(job.handoff.id);
  }

  private finish(job: Job, arrive: boolean): void {
    if (job.dead) return;
    job.dead = true;
    if (arrive) this.sendArrived(job);
    if (!job.released) {
      job.released = true;
      job.actor.setCarrying(false);
      job.actor.endTask(); // it walks back to its seat
    }
    job.folder?.dispose();
    job.folder = null;
    const index = this.running.indexOf(job);
    if (index >= 0) this.running.splice(index, 1);
  }

  dispose(): void {
    this.interrupt();
  }
}
