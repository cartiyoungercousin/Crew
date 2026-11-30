import type { Object3D } from 'three';
import type { AgentState } from '@shared/agent';
import { needsOwner } from '@shared/animationReactions';
import type { CharacterActor } from '../character/CharacterActor';
import type { DeskSlot } from '../scene/deskLayout';
import './gagClips';
import {
  GagScheduler,
  seededRandom,
  type GagActorInfo,
  type GagKind,
  type GagName,
  type GagPlan,
  type GagSnapshot,
} from './gagScheduler';
import { CatNapGag, PugChairGag } from './visitGags';
import { ChairSpinGag, CoffeeWobbleGag, PenGag } from './seatedGags';
import type { Gag, GagContext } from './gagTypes';

export interface GagEnv {
  scene: Object3D;
  actors: ReadonlyMap<string, CharacterActor>;
  slotOf(agentId: string): DeskSlot | null;
  agent(agentId: string): AgentState | undefined;
  reducedMotion(): boolean;
  focus(): boolean;
  // A handoff run, a visit by the user's avatar or the intro is in progress.
  officeBusy(): boolean;
  bubbleOpen(): boolean;
  // Seeded in tests.
  random?(): number;
}

const POLL_EVERY = 1;
const STOP_GRACE = 3.5;

export function kindOf(actor: Pick<CharacterActor, 'characterDef' | 'isAnimal'>): GagKind {
  if (!actor.isAnimal) return 'person';
  const def = actor.characterDef;
  const species = def?.custom?.species ?? def?.id;
  return species === 'pug' ? 'pug' : species === 'cat' ? 'cat' : 'otherAnimal';
}

export class GagDirector {
  readonly scheduler: GagScheduler;
  private gag: Gag | null = null;
  private clock = 0;
  private nextPoll = 0;
  private stopAge = -1;
  private readonly rng: () => number;
  private readonly ctx: GagContext;
  readonly log: string[] = [];

  constructor(
    private readonly env: GagEnv,
    scheduler?: GagScheduler,
  ) {
    this.rng = env.random ?? seededRandom((Math.random() * 2 ** 32) >>> 0);
    this.scheduler = scheduler ?? new GagScheduler(this.rng, 0);
    this.ctx = {
      scene: env.scene,
      actor: (id) => env.actors.get(id),
      slotOf: (id) => env.slotOf(id),
      random: this.rng,
    };
  }

  get time(): number {
    return this.clock;
  }

  // A gag is on stage (the office must keep drawing at full rate).
  get active(): boolean {
    return this.gag !== null;
  }

  get running(): GagName | null {
    return this.gag?.name ?? null;
  }

  // The phase of the running gag (for the debug handle and tests).
  get phase(): string | null {
    return this.gag?.phase ?? null;
  }

  snapshot(): GagSnapshot {
    const actors: GagActorInfo[] = [];
    for (const [id, actor] of this.env.actors) {
      const agent = this.env.agent(id);
      const hasDesk = this.env.slotOf(id) !== null;
      actors.push({
        id,
        kind: kindOf(actor),
        visual: actor.visualNow,
        stateFor: actor.stateAgeSeconds,
        seated: actor.seatedNow && !actor.moving,
        away: hasDesk && actor.placeNow !== 'desk' && !actor.moving && !actor.taskActive,
        hasDesk,
        shown: actor.isShown,
        // (an activity of the lively office holds the character too: no gag takes it, and it takes
        // no gag's chair)
        tasked: actor.taskActive || actor.gagHolds || actor.lifeBusy,
        needsYou: agent ? needsOwner(agent) : false,
        hasHands: !actor.isAnimal && actor.boneOf('rightHand') !== null,
      });
    }
    return {
      actors,
      reducedMotion: this.env.reducedMotion(),
      focus: this.env.focus(),
      officeBusy: this.env.officeBusy(),
      bubbleOpen: this.env.bubbleOpen(),
    };
  }

  /** Once a frame */
  update(dt: number): void {
    this.clock += dt;
    const gag = this.gag;
    if (gag) {
      this.updateRunning(gag, dt);
      return;
    }
    if (this.clock < this.nextPoll) return;
    this.nextPoll = this.clock + POLL_EVERY;
    const plan = this.scheduler.pick(this.snapshot(), this.clock);
    if (plan) this.start(plan);
  }

  private updateRunning(gag: Gag, dt: number): void {
    // anyone gone, or the room has to be serious: stop (gracefully; a hard stop if it drags on)
    const gone = gag.involved.some((id) => !this.env.actors.has(id));
    if (gone) gag.stop(true);
    else if (this.stopAge < 0 && this.mustStop()) {
      this.stopAge = 0;
      gag.stop(false);
      this.note(`stop ${gag.name} (${gag.phase})`);
    } else if (this.stopAge >= 0) {
      this.stopAge += dt;
      if (this.stopAge > STOP_GRACE) gag.stop(true);
    }
    if (gag.update(dt)) {
      this.note(`end ${gag.name}`);
      this.gag = null;
      this.stopAge = -1;
      this.scheduler.finished(this.clock);
    }
  }

  /** The things that end a gag at once: the user's needs and the settings that turn the humor down */
  private mustStop(): boolean {
    if (
      this.env.reducedMotion() ||
      this.env.focus() ||
      this.env.officeBusy() ||
      this.env.bubbleOpen()
    )
      return true;
    for (const id of this.env.actors.keys()) {
      const agent = this.env.agent(id);
      if (agent && needsOwner(agent)) return true;
    }
    return false;
  }

  private build(plan: GagPlan): Gag | null {
    switch (plan.gag) {
      case 'chairSpin':
        return new ChairSpinGag(this.ctx, plan.actorId);
      case 'penTap':
        return new PenGag(this.ctx, plan.actorId);
      case 'coffeeWobble':
        return new CoffeeWobbleGag(this.ctx, plan.actorId);
      case 'pugChair':
        return plan.hostId ? new PugChairGag(this.ctx, plan.actorId, plan.hostId) : null;
      case 'catNap':
        return new CatNapGag(this.ctx, plan.actorId, plan.hostId ?? plan.actorId);
    }
  }

  private start(plan: GagPlan): boolean {
    const gag = this.build(plan);
    if (!gag) return false;
    this.gag = gag;
    this.stopAge = -1;
    this.scheduler.started(plan, this.clock);
    this.note(`start ${plan.gag} ${plan.actorId}${plan.hostId ? ' @' + plan.hostId : ''}`);
    return true;
  }

  run(name: GagName, agentId?: string, hostId?: string): string {
    if (this.gag) return `busy: ${this.gag.name}`;
    const plans = this.scheduler
      .eligible(this.snapshot(), true)
      .filter(
        (p) =>
          p.gag === name && (!agentId || p.actorId === agentId) && (!hostId || p.hostId === hostId),
      );
    if (plans.length === 0) return 'no agent fits';
    return this.start(plans[0]!) ? `started ${name} ${plans[0]!.actorId}` : 'could not start';
  }

  // Stop the running gag now (`hard`) or the graceful way. The dev hook and the room rebuild use
  // it.
  abort(hard = true): void {
    const gag = this.gag;
    if (!gag) return;
    gag.stop(hard);
    if (hard) {
      gag.update(0);
      this.note(`abort ${gag.name}`);
      this.gag = null;
      this.stopAge = -1;
      this.scheduler.finished(this.clock);
    } else if (this.stopAge < 0) {
      this.stopAge = 0;
    }
  }

  dispose(): void {
    this.abort(true);
  }

  private note(text: string): void {
    this.log.push(`${this.clock.toFixed(1)} ${text}`);
    if (this.log.length > 40) this.log.shift();
  }
}
