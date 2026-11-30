import type { TimeOfDayName } from '../../../../shared/theme/sceneTokens';
import { createRng, range, type Rng } from '../rng';
import { Ledger, NO_ZONES, type Reservation, type Zones } from '../reservations';
import type { ZoneGate } from '../zones';
import type { Season } from '../motion';
import type { StageId } from '../theme';
import { TUNING, type BackdropTuning } from '../tuning';
import type { WeatherKind } from '../weather';
import { RARITIES, type Rarity, type VignetteDef } from './types';

export const INTERVALS: Readonly<
  Record<Rarity, { every: [number, number]; first: [number, number] }>
> = TUNING.clocks as unknown as Readonly<
  Record<Rarity, { every: [number, number]; first: [number, number] }>
>;
export const MAX_ACTIVE = TUNING.maxActive;
export const RARE_PER_DAY = TUNING.rarePerDay;
export const RECENT = TUNING.recent;
export const RETRY_SECONDS = TUNING.retrySeconds;
export const SUSPEND_FADE_SECONDS = 1.6;
export const EVENT_PATIENCE_SECONDS = 90;
export const EVENT_COOLDOWN_SECONDS = 45;
/** A scene keeps its zones this long after it ends: its ribbon (0.9 s) is still shrinking away */
export const SETTLE_SECONDS = 1.2;

export interface Run {
  /** A counter, unique per scheduler */
  serial: number;
  def: VignetteDef;
  t: number;
  /** Seeds this run's choices (direction, lane, colour) */
  seed: number;
  mirror: boolean;
  suspended: number;
}

export interface TickContext {
  allowed: boolean;
  preset: TimeOfDayName;
  season: Season;
  // A number that changes with the local calendar day (see dayKey).
  day: number;
  weather?: boolean;
  weatherKind?: WeatherKind | null;
}

function weatherMatches(
  wet: NonNullable<VignetteDef['wet']>,
  ctx: Pick<TickContext, 'weather' | 'weatherKind'>,
): boolean {
  const kind = ctx.weatherKind ?? (ctx.weather ? 'any' : null);
  if (kind === null) return false;
  return wet === 'any' || kind === 'any' || kind === wet;
}

export function eligible(
  def: VignetteDef,
  ctx: Pick<TickContext, 'preset' | 'season' | 'weather' | 'weatherKind'>,
): boolean {
  if (def.presets && !def.presets.includes(ctx.preset)) return false;
  if (def.seasons && !def.seasons.includes(ctx.season)) return false;
  if (def.dry && (ctx.weather || ctx.weatherKind)) return false;
  if (def.wet && !weatherMatches(def.wet, ctx)) return false;
  return true;
}

export class VignetteScheduler {
  readonly active: Run[] = [];
  /** Ids in the order they started, newest last (for "no repeats") */
  readonly history: string[] = [];
  private readonly rng: Rng;
  private readonly countdown: Record<Rarity, number>;
  private readonly rareToday = { day: Number.NaN, count: 0 };
  private serial = 0;
  private eventWaiting: number | null = null;
  private eventCooldown = 0;
  // Active seconds since the start (the time base of the ledger: it stands still while the office
  // is calm).
  private clock = 0;
  readonly ledger = new Ledger();
  private gate: ZoneGate | null = null;
  // serial of a run -> its reservation.
  private readonly held = new Map<number, number>();

  constructor(
    private readonly catalog: readonly VignetteDef[],
    seed = 1,
    private readonly max = MAX_ACTIVE,
    private readonly available: (def: VignetteDef) => boolean = () => true,
    private readonly tuning: BackdropTuning = TUNING,
  ) {
    this.rng = createRng(seed);
    this.countdown = {
      common: range(this.rng, ...tuning.clocks.common.first),
      uncommon: range(this.rng, ...tuning.clocks.uncommon.first),
      rare: range(this.rng, ...tuning.clocks.rare.first),
    };
  }

  private idleFor = 0;

  stageBusy(stage: StageId): boolean {
    return this.active.some((r) => stagesOf(r.def).includes(stage));
  }

  private stagesBusy(def: VignetteDef): boolean {
    return stagesOf(def).some((s) => this.stageBusy(s));
  }

  // Active seconds since the start: the ledger's clock.
  get now(): number {
    return this.clock;
  }

  /** The zones a vignette would hold (the layout of the lanes decides); none without a gate */
  setGate(gate: ZoneGate | null, holdFirst?: () => void): void {
    const changed = gate !== this.gate;
    this.gate = gate;
    if (changed) this.relayout(holdFirst);
  }

  private relayout(holdFirst?: () => void): Run[] {
    // the scenes that ended and are only settling (their ribbons shrinking away)
    const mine = new Set(this.held.values());
    for (const r of [...this.ledger.held()])
      if (r.owner.startsWith('vignette:') && !mine.has(r.id)) this.ledger.release(r.id);
    for (const id of mine) this.ledger.release(id);
    this.held.clear();
    holdFirst?.();
    const ended: Run[] = [];
    for (const run of [...this.active]) {
      const zones = this.zones(run.def);
      if (zones.ground.length === 0 && zones.air.length === 0) continue;
      const held = this.ledger.reserve(
        `vignette:${run.def.id}`,
        zones,
        this.clock,
        this.clock + Math.max(0, run.def.duration - run.t) + SETTLE_SECONDS,
      );
      if (held) this.held.set(run.serial, held.id);
      else {
        this.active.splice(this.active.indexOf(run), 1);
        ended.push(run);
      }
    }
    return ended;
  }

  private zones(def: VignetteDef): Zones {
    return this.gate ? this.gate.footprint(def) : NO_ZONES;
  }

  zoneBlocked(def: VignetteDef): boolean {
    return !this.ledger.free(
      this.zones(def),
      this.clock,
      this.clock + def.duration + SETTLE_SECONDS,
    );
  }

  zonesFree(zones: Zones, seconds: number): boolean {
    return this.ledger.free(zones, this.clock, this.clock + seconds);
  }

  holdZones(owner: string, zones: Zones, seconds: number): Reservation | null {
    return this.ledger.reserve(owner, zones, this.clock, this.clock + seconds);
  }

  tick(dt: number, ctx: TickContext): Run[] {
    const started: Run[] = [];
    // A celebration nobody has seen for a while is stale (a calm office does not get fireworks
    // hours later).
    if (this.eventWaiting !== null) {
      this.eventWaiting += dt;
      if (this.eventWaiting > EVENT_PATIENCE_SECONDS) this.eventWaiting = null;
    }
    if (!ctx.allowed) {
      for (const run of this.active) run.suspended += dt;
      return started;
    }
    this.clock += dt;
    this.ledger.prune(this.clock);
    for (const run of this.active) {
      run.suspended = 0;
      run.t += dt;
    }
    for (let i = this.active.length - 1; i >= 0; i--) {
      if (this.active[i]!.t >= this.active[i]!.def.duration) this.active.splice(i, 1);
    }
    this.eventCooldown = Math.max(0, this.eventCooldown - dt);
    if (this.eventWaiting !== null) {
      const run = this.tryEvent(ctx);
      if (run) started.push(run);
    }
    // a quiet spell is cut short: nothing in flight for quietMaxSeconds pulls the next common scene
    // in
    this.idleFor = this.active.length === 0 ? this.idleFor + dt : 0;
    if (
      this.tuning.quietMaxSeconds > 0 &&
      this.idleFor > this.tuning.quietMaxSeconds &&
      this.countdown.common > this.tuning.quietPullTo
    ) {
      this.countdown.common = this.tuning.quietPullTo;
    }
    for (const rarity of RARITIES) {
      this.countdown[rarity] -= dt;
      if (this.countdown[rarity] > 0) continue;
      const run = this.tryStart(rarity, ctx);
      if (run) {
        started.push(run);
        this.idleFor = 0;
        this.countdown[rarity] = range(this.rng, ...this.tuning.clocks[rarity].every);
      } else {
        this.countdown[rarity] = this.tuning.retrySeconds;
      }
    }
    return started;
  }

  // Remove the runs that have been suspended long enough to have faded away. Returns how many.
  dropFaded(): number {
    let dropped = 0;
    for (let i = this.active.length - 1; i >= 0; i--) {
      if (this.active[i]!.suspended >= SUSPEND_FADE_SECONDS) {
        this.handBack(this.active[i]!.serial);
        this.active.splice(i, 1);
        dropped++;
      }
    }
    return dropped;
  }

  // Is a big vignette running? (no second one starts)
  bigBusy(): boolean {
    return this.active.some((r) => r.def.big === true);
  }

  force(id: string): Run | null {
    const def = this.catalog.find((d) => d.id === id);
    if (
      !def ||
      this.stagesBusy(def) ||
      this.zoneBlocked(def) ||
      this.active.length >= this.max ||
      (def.big === true && this.bigBusy()) ||
      !this.available(def)
    ) {
      return null;
    }
    return this.begin(def);
  }

  queueEvent(): boolean {
    if (this.eventCooldown > 0 || this.eventWaiting !== null) return false;
    this.eventWaiting = 0;
    return true;
  }

  /** Is a celebration waiting for a free sky? */
  get eventPending(): boolean {
    return this.eventWaiting !== null;
  }

  // Forget a waiting celebration (the user was away, the window was paused: it would be stale by
  // now)
  cancelEvent(): void {
    this.eventWaiting = null;
  }

  clear(): void {
    this.active.length = 0;
    this.held.clear();
    this.ledger.clear();
    this.eventWaiting = null;
  }

  private tryEvent(ctx: TickContext): Run | null {
    if (this.active.length >= this.max) return null;
    const pool = this.catalog.filter(
      (d) =>
        d.event === 'celebrate' &&
        eligible(d, { ...ctx, weather: false }) &&
        !this.stagesBusy(d) &&
        !this.zoneBlocked(d) &&
        !(d.big === true && this.bigBusy()) &&
        this.available(d),
    );
    if (pool.length === 0) return null;
    const chosen = pool[Math.floor(this.rng() * pool.length) % pool.length]!;
    this.eventWaiting = null;
    this.eventCooldown = EVENT_COOLDOWN_SECONDS;
    return this.begin(chosen);
  }

  private tryStart(rarity: Rarity, ctx: TickContext): Run | null {
    if (this.active.length >= this.max) return null;
    if (rarity === 'rare') {
      if (this.rareToday.day !== ctx.day) {
        this.rareToday.day = ctx.day;
        this.rareToday.count = 0;
      }
      if (this.rareToday.count >= this.tuning.rarePerDay) return null;
    }
    const bigBusy = this.bigBusy();
    const pool = this.catalog.filter(
      (d) =>
        d.rarity === rarity &&
        d.event === undefined &&
        eligible(d, ctx) &&
        !this.stagesBusy(d) &&
        !this.zoneBlocked(d) &&
        !(d.big === true && bigBusy) &&
        this.available(d),
    );
    if (pool.length === 0) return null;
    const last = this.history[this.history.length - 1];
    const fresh = pool.filter((d) => !this.history.slice(-this.tuning.recent).includes(d.id));
    const choices = fresh.length > 0 ? fresh : pool.filter((d) => d.id !== last);
    if (choices.length === 0) return null;
    const total = choices.reduce((sum, d) => sum + (d.weight ?? 1), 0);
    let pick = this.rng() * total;
    let chosen = choices[choices.length - 1]!;
    for (const d of choices) {
      pick -= d.weight ?? 1;
      if (pick <= 0) {
        chosen = d;
        break;
      }
    }
    if (rarity === 'rare') this.rareToday.count++;
    return this.begin(chosen);
  }

  private begin(def: VignetteDef): Run {
    const run: Run = {
      serial: ++this.serial,
      def,
      t: 0,
      seed: Math.floor(this.rng() * 4294967296),
      mirror: def.mirror ? this.rng() < 0.5 : false,
      suspended: 0,
    };
    this.active.push(run);
    const zones = this.zones(def);
    if (zones.ground.length > 0 || zones.air.length > 0) {
      const held = this.ledger.reserve(
        `vignette:${def.id}`,
        zones,
        this.clock,
        this.clock + def.duration + SETTLE_SECONDS,
      );
      if (held) this.held.set(run.serial, held.id);
    }
    this.history.push(def.id);
    if (this.history.length > 32) this.history.shift();
    return run;
  }

  private handBack(serial: number): void {
    const id = this.held.get(serial);
    if (id === undefined) return;
    this.held.delete(serial);
    this.ledger.endAt(id, this.clock + SETTLE_SECONDS);
  }
}

// the stages a vignette needs: its own, and any an actor stands on (a cow on the path under a UFO
// in the sky).
export function stagesOf(def: VignetteDef): StageId[] {
  const stages = new Set<StageId>([def.stage]);
  for (const a of def.actors) if (a.stage) stages.add(a.stage);
  return [...stages];
}
