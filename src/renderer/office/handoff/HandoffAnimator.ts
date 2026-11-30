// HandoffAnimator: plays every handoff in the 3D office (SPEC "Handoff animation details")

import { Vector3, type Object3D } from 'three';
import type { Handoff, HandoffStatus } from '@shared/handoff';
import { FolderProp } from '../character/folder';
import type { CharacterActor } from '../character/CharacterActor';
import type { DeskSlot, Placement } from '../scene/deskLayout';
import type { DeskTray } from '../scene/DeskTray';
import { DustTrail } from '../scene/dust';
import { ChuteAnimator, type MailSlotSpot } from './ChuteAnimator';

export type Carrier = Pick<
  CharacterActor,
  | 'taskActive'
  | 'beginTask'
  | 'endTask'
  | 'taskGoTo'
  | 'taskFace'
  | 'setCarrying'
  | 'nod'
  | 'cue'
  | 'carryAnchor'
  | 'floor'
  | 'moving'
  | 'running'
>;

export interface AnimatorEnv {
  scene: Object3D;
  actors: ReadonlyMap<string, CharacterActor>;
  carrierFor?(handoff: Handoff): Carrier | null;
  trays: ReadonlyMap<string, DeskTray>;
  slotOf(agentId: string): DeskSlot | null;
  isBusy(agentId: string): boolean;
  /** Tell main the folder arrived */
  arrived(handoffId: string): void;
  mail?(): MailSlotSpot | null;
  highFive?(carrierId: string, receiverId: string, commit: boolean): boolean;
}

type Variant = 'hand' | 'tray' | 'drop';
type Phase = 'pickup' | 'run' | 'meet' | 'transfer' | 'finish' | 'done';

const PICKUP_SECONDS = 0.6;
const MEET_SECONDS = 1.0;
const MEET_WAIT_RECEIVER = 3.5;
const TRANSFER_SECONDS = 0.5;
const HOLD_SECONDS = 0.55;
const OPEN_SECONDS = 0.9;
const FADE_SECONDS = 0.35;
const RUN_TIMEOUT = 30;
/** The arms let go of the folder first (the carry layer eases out) */
const HIGH_FIVE_DELAY = 0.35;
const HIGH_FIVE_HOLD = 0.9;
const DUST_EVERY = 0.14;
// A handoff older than this when it first reaches the window is not replayed (only its tray state
// is shown).
const STALE_SECONDS = 15;

const easeOutBack = (x: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};
const smooth = (x: number) => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};

interface Job {
  handoff: Handoff;
  carrier: Carrier;
  receiver: CharacterActor;
  variant: Variant;
  phase: Phase;
  t: number;
  folder: FolderProp | null;
  /** Sub-step of `finish` */
  step: number;
  arrivedSent: boolean;
  carrierReleased: boolean;
  receiverTask: boolean;
  /** A high-five follows the hand-over */
  highFive: boolean;
  highFiveIn: number | null;
  hold: number | null;
  receiverHold: number | null;
  dustClock: number;
  from: Vector3;
  dead: boolean;
}

/** Where the carrier stands to meet the receiver: a little further out than the chair-side spot */
function standoffFor(slot: DeskSlot): Placement {
  const dx = slot.approach.x - slot.seat.x;
  const dz = slot.approach.z - slot.seat.z;
  const len = Math.hypot(dx, dz) || 1;
  const reach = 0.85;
  return {
    x: slot.seat.x + (dx / len) * reach,
    z: slot.seat.z + (dz / len) * reach,
    yaw: slot.approach.yaw,
  };
}

const _a = new Vector3();
const _b = new Vector3();
const _floor = { x: 0, z: 0, yaw: 0 };
const _floor2 = { x: 0, z: 0, yaw: 0 };

export class HandoffAnimator {
  private readonly pending: Job[] = [];
  private readonly running: Job[] = [];
  private readonly seen = new Map<string, HandoffStatus>();
  private readonly statuses = new Map<string, HandoffStatus>();
  private readonly dust: DustTrail;
  private readonly chute: ChuteAnimator;
  private first = true;

  constructor(private readonly env: AnimatorEnv) {
    this.dust = new DustTrail(env.scene);
    this.chute = new ChuteAnimator({
      scene: env.scene,
      actors: env.actors,
      trays: env.trays,
      mail: () => env.mail?.() ?? null,
      arrived: (id) => env.arrived(id),
      statusOf: (id) => this.statuses.get(id),
    });
  }

  get activeCount(): number {
    return this.pending.length + this.running.length + this.chute.activeCount;
  }

  describe(): string[] {
    return [
      ...this.running.map((j) => `${j.handoff.kind}:${j.variant}:${j.phase}`),
      ...this.chute.describe(),
    ];
  }

  // The handoff list changed. Starts jobs for new carrying handoffs, reconciles trays.
  handleHandoffs(list: readonly Handoff[]): void {
    const wasFirst = this.first;
    this.first = false;
    const now = Date.now();
    for (const h of list) {
      const before = this.seen.get(h.id);
      this.seen.set(h.id, h.status);
      this.statuses.set(h.id, h.status);
      if (before === undefined) {
        const stale = wasFirst && now - h.createdAt > STALE_SECONDS * 1000;
        if (h.status === 'carrying' && !stale) this.enqueue(h);
        continue;
      }
      if (before === h.status) continue;
      if (h.status === 'cancelled') this.cancelJob(h.id);
    }
    // Forget old ids so the maps stay small.
    const ids = new Set(list.map((h) => h.id));
    for (const id of [...this.seen.keys()]) {
      if (!ids.has(id) && !this.jobFor(id) && !this.chute.owns(id)) {
        this.seen.delete(id);
        this.statuses.delete(id);
      }
    }
    this.reconcileTrays(list);
  }

  private reconcileTrays(list: readonly Handoff[]): void {
    const byId = new Map(list.map((h) => [h.id, h]));
    for (const h of list) {
      if (h.kind === 'file' || h.status !== 'queued') continue; // user and workflow folders wait in the tray
      if (h.chute) continue;
      const tray = this.env.trays.get(h.to);
      if (tray && !tray.has(h.id) && !this.jobFor(h.id)) tray.add(h.id, h.color, h.title);
    }
    for (const tray of this.env.trays.values()) {
      for (const id of tray.ids()) {
        const h = byId.get(id);
        // Waiting (queued), or just dropped and main has not answered yet (still carrying)
        if (h && (h.status === 'queued' || h.status === 'carrying')) continue;
        if (this.jobFor(id)) continue;
        tray.remove(id, h?.status === 'started' ? 'started' : 'cancelled');
      }
    }
  }

  private jobFor(id: string): Job | undefined {
    return (
      this.running.find((j) => j.handoff.id === id) ?? this.pending.find((j) => j.handoff.id === id)
    );
  }

  private enqueue(handoff: Handoff): void {
    if (handoff.chute && this.chute.enqueue(handoff)) return;
    const carrier = this.env.carrierFor?.(handoff) ?? this.env.actors.get(handoff.from);
    const receiver = this.env.actors.get(handoff.to);
    if (!carrier || !receiver || !this.env.slotOf(handoff.to)) {
      this.env.arrived(handoff.id); // nothing to animate: let main carry on
      return;
    }
    this.pending.push({
      handoff,
      carrier,
      receiver,
      variant: 'hand',
      phase: 'pickup',
      t: 0,
      folder: null,
      step: 0,
      arrivedSent: false,
      carrierReleased: true,
      receiverTask: false,
      highFive: false,
      highFiveIn: null,
      hold: null,
      receiverHold: null,
      dustClock: 0,
      from: new Vector3(),
      dead: false,
    });
  }

  private cancelJob(id: string): void {
    this.chute.cancel(id);
    const pendingIndex = this.pending.findIndex((j) => j.handoff.id === id);
    if (pendingIndex >= 0) this.pending.splice(pendingIndex, 1);
    const job = this.running.find((j) => j.handoff.id === id);
    if (job) {
      job.arrivedSent = true; // cancelled: nothing is arriving
      this.finishJob(job, false);
    }
  }

  interrupt(): void {
    this.chute.interrupt();
    for (const job of [...this.running]) this.finishJob(job, true);
    for (const job of this.pending.splice(0)) this.sendArrived(job);
  }

  update(dt: number): void {
    // Start waiting jobs whose carrier is free.
    for (let i = 0; i < this.pending.length; i++) {
      const job = this.pending[i];
      if (!job) continue;
      const status = this.statuses.get(job.handoff.id);
      if (status !== 'carrying') {
        // Settled (cancelled, or main's fallback already started it) before we could play it.
        this.pending.splice(i--, 1);
        if (status !== 'cancelled') this.sendArrived(job);
        continue;
      }
      if (job.carrier.taskActive) continue;
      this.pending.splice(i--, 1);
      this.start(job);
    }
    for (const job of [...this.running]) {
      if (!job.dead) this.step(job, dt);
    }
    this.chute.update(dt);
    this.dust.update(dt);
  }

  private start(job: Job): void {
    job.carrier.beginTask();
    job.carrierReleased = false;
    job.carrier.setCarrying(true);
    job.carrier.cue('pickUp', 0.9); // bends down to pick the folder up
    const folder = new FolderProp(job.handoff.color, job.handoff.title);
    folder.setScale(0.001);
    this.env.scene.add(folder.group);
    job.folder = folder;
    job.phase = 'pickup';
    job.t = 0;
    this.running.push(job);
  }

  private step(job: Job, dt: number): void {
    job.t += dt;
    if (job.highFiveIn !== null) {
      job.highFiveIn -= dt;
      if (job.highFiveIn <= 0) {
        job.highFiveIn = null;
        if (!this.env.highFive?.(job.handoff.from, job.handoff.to, true)) {
          // not allowed after all (a cooldown, an approval, reduced motion): both are released now
          job.hold = 0;
          job.receiverHold = 0;
        }
      }
    }
    if (job.hold !== null) {
      job.hold -= dt;
      if (job.hold <= 0) {
        job.hold = null;
        this.releaseCarrier(job);
      }
    }
    if (job.receiverHold !== null) {
      job.receiverHold -= dt;
      if (job.receiverHold <= 0) {
        job.receiverHold = null;
        if (job.receiverTask) {
          job.receiver.endTask(); // sits back down at its desk
          job.receiverTask = false;
        }
      }
    }
    const { carrier, receiver, folder } = job;
    switch (job.phase) {
      case 'pickup': {
        // The folder pops into the carrier's hands.
        if (folder) {
          folder.setScale(Math.max(0.001, easeOutBack(Math.min(1, job.t / 0.4))));
          this.holdFolder(job, carrier);
        }
        if (job.t >= PICKUP_SECONDS) {
          const slot = this.env.slotOf(job.handoff.to);
          if (!slot) {
            this.finishJob(job, true);
            return;
          }
          carrier.taskGoTo(standoffFor(slot));
          job.phase = 'run';
          job.t = 0;
        }
        return;
      }
      case 'run': {
        this.holdFolder(job, carrier);
        if (carrier.running) {
          job.dustClock += dt;
          if (job.dustClock >= DUST_EVERY) {
            job.dustClock = 0;
            carrier.floor(_floor);
            this.dust.emit(_floor.x, _floor.z, Math.sin(_floor.yaw), Math.cos(_floor.yaw));
          }
        }
        if ((job.t > 0.25 && !carrier.moving) || job.t > RUN_TIMEOUT) {
          // Four puffs as the runner skids to a stop
          carrier.floor(_floor);
          this.dust.burst(_floor.x, _floor.z, 4);
          this.beginMeet(job);
        }
        return;
      }
      case 'meet': {
        this.holdFolder(job, carrier);
        this.faceEachOther(job);
        if (job.step === 0) {
          if (job.variant === 'hand') {
            // wait until the receiver is up and in place (or give up waiting), then both nod.
            const ready = !receiver.moving && receiver.distanceToSeat() < 0.5;
            if (!ready && job.t <= MEET_WAIT_RECEIVER) return;
          }
          job.step = 1;
          job.t = 0;
          if (job.variant !== 'tray') {
            carrier.nod();
            receiver.nod(); // a delivery to a working reader nods without leaving its desk
            if (job.variant === 'hand') {
              carrier.cue('handOver', 1.2);
              receiver.cue('receive', 1.4); // stands with hands out, nodding
            }
          }
          return;
        }
        if (job.t >= (job.variant === 'tray' ? 0.3 : MEET_SECONDS)) {
          job.phase = 'transfer';
          job.t = 0;
          job.step = 0;
          if (folder) job.from.copy(folder.group.position);
          carrier.setCarrying(false);
        }
        return;
      }
      case 'transfer': {
        const k = Math.min(1, job.t / TRANSFER_SECONDS);
        if (folder) this.flyFolder(job, k, this.destination(job, _b));
        if (k >= 1) {
          // The carrier is done: it walks home (its normal movement resumes) while the folder
          // finishes its delivery
          if (job.variant === 'hand' && this.wantsHighFive(job)) {
            job.highFive = true;
            job.hold = Infinity;
          } else {
            this.releaseCarrier(job);
          }
          job.phase = 'finish';
          job.t = 0;
          job.step = 0;
          if (job.variant === 'hand') receiver.setCarrying(true);
        }
        return;
      }
      case 'finish':
        this.finish(job);
        return;
      default:
        return;
    }
  }

  private wantsHighFive(job: Job): boolean {
    const from = job.handoff.from;
    return (
      job.carrier === this.env.actors.get(from) &&
      (this.env.highFive?.(from, job.handoff.to, false) ?? false)
    );
  }

  private beginMeet(job: Job): void {
    const h = job.handoff;
    const receiverFree = !job.receiver.taskActive;
    if (h.kind === 'file') job.variant = 'drop';
    else if (h.toTray || this.env.isBusy(h.to)) job.variant = 'tray';
    else job.variant = receiverFree ? 'hand' : 'drop';
    if (job.variant === 'hand') {
      job.receiver.beginTask();
      job.receiverTask = true;
    }
    job.phase = 'meet';
    job.t = 0;
    job.step = 0;
    this.faceEachOther(job);
  }

  private faceEachOther(job: Job): void {
    job.carrier.floor(_floor);
    job.receiver.floor(_floor2);
    if (job.variant === 'tray') {
      // Turn to the desk (the receiver's seat is right behind it).
      const slot = this.env.slotOf(job.handoff.to);
      if (slot) {
        job.carrier.taskFace(Math.atan2(slot.center.x - _floor.x, slot.center.z - _floor.z));
      }
      return;
    }
    job.carrier.taskFace(Math.atan2(_floor2.x - _floor.x, _floor2.z - _floor.z));
    if (job.receiverTask) {
      job.receiver.taskFace(Math.atan2(_floor.x - _floor2.x, _floor.z - _floor2.z));
    }
  }

  // Where the carried folder flies to.
  private destination(job: Job, out: Vector3): Vector3 {
    if (job.variant === 'hand') return job.receiver.carryAnchor(out);
    const tray = this.env.trays.get(job.handoff.to);
    if (tray) return tray.landing(out);
    return job.receiver.carryAnchor(out);
  }

  private flyFolder(job: Job, k: number, to: Vector3): void {
    const folder = job.folder;
    if (!folder) return;
    const e = smooth(k);
    folder.group.position.lerpVectors(job.from, to, e);
    folder.group.position.y += Math.sin(Math.PI * k) * 0.14;
  }

  /** The delivery after the folder arrived (see the header comment) */
  private finish(job: Job): void {
    const { folder, receiver } = job;
    if (!folder) {
      this.finishJob(job, true);
      return;
    }
    if (job.variant === 'tray') {
      const tray = this.env.trays.get(job.handoff.to);
      const status = this.statuses.get(job.handoff.id);
      // Into the tray (unless main already moved on: started by its fallback, or cancelled).
      if (tray && (status === 'carrying' || status === 'queued')) {
        tray.add(job.handoff.id, job.handoff.color, job.handoff.title);
      }
      this.sendArrived(job);
      this.finishJob(job, false);
      return;
    }

    if (job.variant === 'hand') {
      if (job.step === 0) {
        // The receiver holds the folder for a moment (it is up, facing the carrier).
        receiver.floor(_floor2);
        receiver.carryAnchor(_a);
        folder.group.position.copy(_a);
        folder.group.rotation.y = _floor2.yaw;
        if (job.t >= HOLD_SECONDS) {
          job.step = 1;
          job.t = 0;
          job.from.copy(folder.group.position);
          receiver.setCarrying(false);
          if (job.highFive) {
            // Both stay on their feet for the high-five while the folder goes to the desk; the turn
            // is not waiting for it.
            job.highFiveIn = HIGH_FIVE_DELAY;
            job.hold = HIGH_FIVE_DELAY + HIGH_FIVE_HOLD;
            job.receiverHold = HIGH_FIVE_DELAY + HIGH_FIVE_HOLD;
          } else {
            receiver.endTask(); // sits back down at its desk
            job.receiverTask = false;
          }
        }
        return;
      }
    }

    // Open the folder on the desk (hand: after the receiver sat; drop: where it landed).
    const tray = this.env.trays.get(job.handoff.to);
    if (job.variant === 'hand' && job.step === 1) {
      const k = Math.min(1, job.t / 0.45);
      if (tray) tray.landing(_b);
      else receiver.carryAnchor(_b);
      this.flyFolder(job, k, _b);
      if (k >= 1) {
        job.step = 2;
        job.t = 0;
      }
      return;
    }
    if (job.variant === 'drop' && job.step === 0) {
      job.step = 2;
      job.t = 0;
    }
    if (job.step === 2) {
      const open = Math.min(1, job.t / OPEN_SECONDS);
      folder.setOpen(smooth(open));
      if (tray) tray.landing(_b);
      folder.group.position.copy(_b);
      if (open >= 1) {
        // Delivered: the receiver has the folder open on its desk. Main starts its turn now.
        this.sendArrived(job);
        job.step = 3;
        job.t = 0;
      }
      return;
    }
    if (job.step === 3) {
      const k = Math.min(1, job.t / FADE_SECONDS);
      folder.setOpacity(1 - k);
      folder.setScale(Math.max(0.001, 1 - 0.3 * k));
      if (k >= 1) this.finishJob(job, false);
    }
  }

  private holdFolder(job: Job, who: Carrier): void {
    const folder = job.folder;
    if (!folder) return;
    who.carryAnchor(_a);
    who.floor(_floor);
    const bob = Math.abs(Math.sin(performance.now() * 0.012)) * (who.moving ? 0.025 : 0);
    folder.group.position.set(_a.x, _a.y + bob, _a.z);
    folder.group.rotation.y = _floor.yaw;
  }

  private releaseCarrier(job: Job): void {
    if (job.carrierReleased) return;
    job.carrierReleased = true;
    job.carrier.setCarrying(false);
    job.carrier.endTask();
  }

  private sendArrived(job: Job): void {
    if (job.arrivedSent) return;
    job.arrivedSent = true;
    this.env.arrived(job.handoff.id);
  }

  private finishJob(job: Job, arrive: boolean): void {
    if (job.dead) return;
    job.dead = true;
    if (arrive) this.sendArrived(job);
    this.releaseCarrier(job);
    if (job.receiverTask) {
      job.receiver.setCarrying(false);
      job.receiver.endTask();
      job.receiverTask = false;
    }
    job.folder?.dispose();
    job.folder = null;
    const index = this.running.indexOf(job);
    if (index >= 0) this.running.splice(index, 1);
  }

  dispose(): void {
    this.interrupt();
    this.chute.dispose();
    this.dust.dispose();
  }
}
