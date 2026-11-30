// The useful pieces at run time (Crew House gadgets)

import { Group, Mesh, type Object3D, type WebGLRenderer } from 'three';
import { EXTRA_BY_ID, gadgetOf } from '@shared/home/catalogExtras';
import { drivewaysOf, roomsOf, type Blueprint } from '@shared/home/blueprint';
import { degToYaw, rotateY, type Rect } from '@shared/home/geometry';
import { itemFootprint } from '@shared/home/layout';
import { itemCover } from '../build/placer';
import { isTyping } from '../typingTarget';
import type { BoardRow } from '../board/boardRows';
import type { Shape } from '../player/interactions';
import { poursDrive } from '../world/driveways';
import type { HouseWorld } from '../world/HouseWorld';
import type { PlanItem } from '../world/plan';
import { renderThumbnail } from '../world/catalog/thumbnail';
import { VEHICLE_POINTS } from '../world/catalog/models/vehicles';
import { makeBehavior, type AgentRun, type Behavior, type GadgetEnv } from './behaviors';
import { GadgetMusic } from './gadgetMusic';
import { GadgetNote } from './GadgetNote';
import { GadgetSfx } from './gadgetSfx';
import { lampKindOf, lampLights, type LampLight } from './catalogLamps';
import { lampBehavior, type LampBehavior } from './lampFx';
import { buildDrivewayPads } from './DrivewayPads';
import { devArrange, type ArrangeWant } from './devArrange';
import type { HomeView } from '@shared/home/ipc';

// A crosshair target of a gadget (world metres).
export interface GadgetTarget {
  id: string;
  label: string;
  shape: Shape;
  priority: number;
}

// Where the player goes after E (world metres): the house's own settle (sit, lie, stand at a
// station).
export interface GadgetSettle {
  x: number;
  y: number;
  z: number;
  facing: number;
  pose: 'sit' | 'lie' | 'stand';
  surface: number;
}

export interface CarPlace {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
}

export interface GadgetPort {
  targets(level: number, feet: { x: number; z: number }): GadgetTarget[];
  use(id: string): GadgetSettle | null;
  // the prompt while seated at a gadget (a car's "Get out · L Lights · R Horn"), or null for the
  // house's own
  seatedPrompt(): { key: string; text: string } | null;
  moveCar?(uid: string, at: CarPlace | null): void;
  occupied?(uid: string): boolean;
  leaveCar?(uid: string): void;
  // What a driven vehicle's engine does (null: it stands).
  engine?(uid: string, run: { speed: number; load: number } | null): void;
  agentCar?(uid: string, run: AgentRun | null): void;
  litLamps(opts?: { level?: number; outside?: boolean }): LampLight[];
}

export interface GadgetDeps {
  container(): HTMLElement | null;
  rows(): readonly BoardRow[];
  night(): number;
  setHour(hour: number | null): void;
  reduced(): boolean;
}

export interface GadgetFrame {
  player: { x: number; y: number; z: number; level: number; mode: string } | null;
  night: number;
  reduced: boolean;
}

interface Entry {
  uid: string;
  plan: PlanItem;
  key: string;
  holder: Group;
  beh: Behavior;
  away?: CarPlace;
  lamp?: LampBehavior;
}

const SEATED = new Set(['sit', 'lie', 'station', 'drive']);
// metres from the walking player within which a gadget's live parts are drawn.
const LIVE_RANGE = 26;
const ROAD_RANGE = 90;

function kindOf(p: PlanItem): ReturnType<typeof gadgetOf> {
  return gadgetOf(p.cat.id) ?? (VEHICLE_POINTS[p.cat.id] ? 'vehicle' : null);
}

function poseKey(p: PlanItem): string {
  return `${p.cat.id}|${p.item.variant ?? ''}|${p.level}|${p.x}|${p.y}|${p.z}|${p.yaw}`;
}

export class Gadgets implements GadgetPort {
  private world: HouseWorld | null = null;
  private items: readonly PlanItem[] | null = null;
  private blueprint: Blueprint | null = null;
  private pads: Group | null = null;
  private root0: Object3D | null = null;
  private readonly entries = new Map<string, Entry>();
  readonly sfx = new GadgetSfx();
  readonly music = new GadgetMusic();
  readonly note: GadgetNote;
  private occupant: {
    uid: string;
    at: { x: number; z: number };
    seat: { x: number; z: number };
    since: number;
    settled: boolean;
  } | null = null;
  private waiting: string | null = null;
  private seated = false;
  private t = 0;
  private visible = true;

  constructor(private readonly deps: GadgetDeps) {
    this.note = new GadgetNote(() => deps.container());
    window.addEventListener('keydown', this.onKey, true);
  }

  sync(world: HouseWorld | null): void {
    const items = world?.plan?.items ?? null;
    // (a rebuilt house keeps its HouseWorld but gets new level roots: the live parts move to the
    // new ones)
    const root0 = world?.levelRoot(0) ?? null;
    if (world === this.world && items === this.items && root0 === this.root0) return;
    const worldChanged =
      world !== this.world ||
      root0 !== this.root0 ||
      (world?.data?.blueprint ?? null) !== this.blueprint;
    this.world = world;
    this.items = items;
    this.root0 = root0;
    if (worldChanged) {
      // the driveway pads of the tier (rebuilt with the house: a new tier has new spots)
      this.pads?.removeFromParent();
      this.pads?.traverse((o) => (o as Mesh).geometry?.dispose());
      this.pads = null;
      this.blueprint = world?.data?.blueprint ?? null;
      const root = world?.levelRoot(0);
      if (this.blueprint && root) {
        // (a spot with driveway paving on it already keeps that
        const poured = poursDrive(this.blueprint)
          ? drivewaysOf(this.blueprint).map((d) => d.rect)
          : [];
        const paved = [
          ...poured,
          ...(items ?? []).flatMap((q) =>
            q.cat.id === 'driveway' ? [itemCover(q.item, q.cat)].filter((r): r is Rect => !!r) : [],
          ),
        ];
        this.pads = buildDrivewayPads(this.blueprint, paved);
        root.add(this.pads);
      }
    }
    const wanted = new Map<string, PlanItem>();
    for (const p of items ?? []) if (kindOf(p) || lampKindOf(p.cat)) wanted.set(p.item.uid, p);
    for (const [uid, e] of [...this.entries]) {
      const p = wanted.get(uid);
      if (p && poseKey(p) === e.key) {
        e.plan = p;
        if (worldChanged) this.mount(e);
        wanted.delete(uid);
        continue;
      }
      e.beh.dispose();
      e.holder.removeFromParent();
      this.entries.delete(uid);
      if (this.occupant?.uid === uid) this.occupant = null;
      if (this.waiting === uid) this.waiting = null;
    }
    for (const p of wanted.values()) this.add(p);
  }

  private add(p: PlanItem): void {
    const kind = kindOf(p);
    const lampKind = lampKindOf(p.cat);
    if (!kind && !lampKind) return;
    const extra = EXTRA_BY_ID.get(p.cat.id);
    const variants = extra?.variants ?? [];
    const swatch = (variants.find((v) => v[0] === p.item.variant) ?? variants[0])?.[2] ?? '#E89A4F';
    const uid = p.item.uid;
    const env: GadgetEnv = {
      sfx: this.sfx,
      music: this.music,
      note: this.note,
      rows: () => this.deps.rows(),
      night: () => this.deps.night(),
      setHour: (h) => this.deps.setHour(h),
      reduced: () => this.deps.reduced(),
      room: () => this.roomOf(uid),
      toLot: (x, z) => this.toLot(uid, x, z),
      fromLot: (x, z) => this.fromLot(uid, x, z),
    };
    const lamp = lampKind
      ? lampBehavior(
          {
            uid,
            itemId: p.cat.id,
            kind: lampKind,
            w: p.cat.footprint?.w ?? 0.25,
            d: p.cat.footprint?.d ?? 0.25,
            height: p.cat.height,
            mountY: p.item.mountY ?? null,
          },
          env,
          this.world?.glowParts(p.cat, p.item.variant) ?? [],
        )
      : undefined;
    const beh =
      lamp ??
      (kind
        ? makeBehavior(
            {
              kind,
              itemId: p.cat.id,
              variantSwatch: swatch,
              w: extra?.w ?? p.cat.footprint?.w ?? 1,
              d: extra?.d ?? p.cat.footprint?.d ?? 1,
              height: extra?.tall ?? p.cat.height,
              uid,
            },
            env,
            extra?.lie?.[0] ?? null,
          )
        : null);
    if (!beh) return;
    const holder = new Group();
    holder.name = `Gadget:${p.cat.id}`;
    holder.add(beh.group);
    const e: Entry = { uid, plan: p, key: poseKey(p), holder, beh, lamp };
    this.entries.set(uid, e);
    this.mount(e);
  }

  // Hang a gadget's live parts at its item, under the level it stands on.
  private mount(e: Entry): void {
    const root = e.away ? this.world?.lotRoot : this.world?.levelRoot(e.plan.level);
    const at = e.away ?? e.plan;
    e.holder.position.set(at.x, at.y, at.z);
    e.holder.rotation.set(-(e.away?.pitch ?? 0), at.yaw, e.away?.roll ?? 0, 'YXZ');
    if (root && e.holder.parent !== root) root.add(e.holder);
  }

  moveCar(uid: string, at: CarPlace | null): void {
    const e = this.entries.get(uid);
    if (!e) return;
    e.away = at ?? undefined;
    this.mount(e);
  }

  occupied(uid: string): boolean {
    return this.occupant?.uid === uid;
  }

  leaveCar(uid: string): void {
    if (this.waiting === uid || this.occupant?.uid === uid) this.entries.get(uid)?.beh.leave?.();
    if (this.waiting === uid) this.waiting = null;
    if (this.occupant?.uid === uid) this.occupant = null;
  }

  agentCar(uid: string, run: AgentRun | null): void {
    this.entries.get(uid)?.beh.agent?.(run);
  }

  playing(uid: string): boolean {
    return !!this.entries.get(uid)?.beh.state().style;
  }

  engine(uid: string, run: { speed: number; load: number } | null): void {
    this.entries.get(uid)?.beh.drive?.(run);
  }

  private placeOf(uid: string): { x: number; y: number; z: number; yaw: number } | undefined {
    const e = this.entries.get(uid);
    return e?.away ?? e?.plan;
  }

  private toLot(uid: string, x: number, z: number): { x: number; z: number } {
    const p = this.placeOf(uid);
    if (!p) return { x, z };
    const o = rotateY(x, z, p.yaw);
    return { x: p.x + o.x, z: p.z + o.z };
  }

  private fromLot(uid: string, x: number, z: number): { x: number; z: number } {
    const p = this.placeOf(uid);
    if (!p) return { x, z };
    return rotateY(x - p.x, z - p.z, -p.yaw);
  }

  // The room a gadget stands in and the footprints of everything else in it (lot metres), for the
  // vacuum's rounds.
  private roomOf(uid: string): { rect: Rect; obstacles: Rect[] } | null {
    const p = this.entries.get(uid)?.plan;
    const data = this.world?.data;
    if (!p || !data) return null;
    const room = roomsOf(data.blueprint, data.layout.expansions).find(
      (r) => r.id === p.item.roomId,
    );
    if (!room) return null;
    const obstacles: Rect[] = [];
    for (const q of this.items ?? []) {
      if (q.item.uid === uid || q.item.roomId !== p.item.roomId || q.cat.walkable) continue;
      const fp = itemFootprint(q.item, q.cat);
      if (fp) obstacles.push(fp);
    }
    return { rect: room.rect, obstacles };
  }

  private worldOf(e: Entry, x = 0, z = 0): { x: number; z: number } | null {
    const world = this.world;
    if (!world) return null;
    const l = this.toLot(e.uid, x, z);
    return world.toWorld(l.x, l.z);
  }

  targets(level: number, feet: { x: number; z: number }): GadgetTarget[] {
    const world = this.world;
    if (!world) return [];
    const out: GadgetTarget[] = [];
    const lotYaw = degToYaw(world.lot.yaw);
    for (const e of this.entries.values()) {
      // (a car that was driven is out on the street or the lawn, whatever floor its garage is on)
      if ((e.away ? 0 : e.plan.level) !== level) continue;
      const at = e.away ?? e.plan;
      const label = e.beh.label();
      if (!label) continue;
      const a = e.beh.aim;
      const w = this.worldOf(e, a.x, a.z);
      if (!w || Math.hypot(w.x - feet.x, w.z - feet.z) > Math.max(4, a.hx + a.hz + 1.5)) continue;
      out.push({
        id: `gadget:${e.uid}`,
        priority: e.beh.priority ?? 2,
        label,
        shape: {
          kind: 'box',
          x: w.x,
          z: w.z,
          hx: a.hx + 0.05,
          hz: a.hz + 0.05,
          yaw: at.yaw + lotYaw,
          y0: at.y + a.y0,
          y1: at.y + a.y1,
        },
      });
    }
    return out;
  }

  use(id: string): GadgetSettle | null {
    const uid = id.startsWith('gadget:') ? id.slice(7) : id;
    const e = this.entries.get(uid);
    const world = this.world;
    if (!e || !world) return null;
    const s = e.beh.use();
    if (!s) return null;
    if (this.waiting === uid) this.waiting = null;
    const w = this.worldOf(e, s.x, s.z);
    if (!w) return null;
    this.occupant = { uid, at: w, seat: { x: s.x, z: s.z }, since: this.t, settled: false };
    const at = e.away ?? e.plan;
    const base = e.plan.cat.placeOn === 'wall' ? e.plan.y - (e.plan.item.mountY ?? 1.2) : at.y;
    return {
      x: w.x,
      y: base,
      z: w.z,
      facing: at.yaw + s.yaw + degToYaw(world.lot.yaw),
      pose: s.pose,
      surface: s.surface,
    };
  }

  litLamps(opts: { level?: number; outside?: boolean } = {}): LampLight[] {
    const world = this.world;
    if (!world) return [];
    const all: LampLight[] = [];
    for (const e of this.entries.values()) {
      if (!e.lamp) continue;
      const w = this.worldOf(e, e.lamp.light.x, e.lamp.light.z);
      if (!w) continue;
      all.push({
        uid: e.uid,
        x: w.x,
        y: e.plan.y + e.lamp.light.y,
        z: w.z,
        level: e.plan.level,
        on: e.lamp.on(),
        outdoor: e.plan.cat.id === 'lampPost',
      });
    }
    return lampLights(all, opts);
  }

  seatedPrompt(): { key: string; text: string } | null {
    const o = this.occupant;
    if (!o?.settled || !this.seated) return null;
    return this.entries.get(o.uid)?.beh.seatedPrompt?.() ?? null;
  }

  private readonly onKey = (ev: KeyboardEvent): void => {
    const o = this.occupant;
    if (!o?.settled || !this.seated || ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (isTyping(ev)) return;
    const k = ev.key.toLowerCase();
    if (this.entries.get(o.uid)?.beh.key?.(k)) {
      // (this listener runs first, in the capture phase: the house's own keys never see a used one)
      ev.preventDefault();
      ev.stopImmediatePropagation();
    }
  };

  update(dt: number, f: GadgetFrame): void {
    this.t += dt;
    const pl = f.player;
    // seated at a gadget: arrived (the glide is over), then got up again
    const o = this.occupant;
    this.seated = false;
    if (o && pl) {
      const sat = this.entries.get(o.uid);
      if (sat?.away) o.at = this.worldOf(sat, o.seat.x, o.seat.z) ?? o.at;
      const near = Math.hypot(pl.x - o.at.x, pl.z - o.at.z) < 0.7;
      const seated = SEATED.has(pl.mode) && near;
      this.seated = seated;
      if (seated) o.settled = true;
      else if (o.settled || this.t - o.since > 3) {
        if (o.settled) this.entries.get(o.uid)?.beh.leave?.();
        this.occupant = null;
      }
    } else if (o && !pl) {
      const beh = this.entries.get(o.uid)?.beh;
      if (o.settled && beh?.pause) {
        beh.pause();
        this.waiting = o.uid;
      } else if (o.settled) beh?.leave?.();
      this.occupant = null;
    }
    for (const e of this.entries.values()) {
      const w = pl ? this.worldOf(e) : null;
      const dist =
        pl && w && pl.level === (e.away ? 0 : e.plan.level)
          ? Math.hypot(w.x - pl.x, w.z - pl.z)
          : Infinity;
      // the live parts are drawn near the walking player (and always in the overview)
      e.holder.visible = !pl || dist < (e.away ? ROAD_RANGE : LIVE_RANGE) || !!e.lamp;
      e.beh.update(dt, {
        dist: this.visible ? dist : Infinity,
        seatedHere: this.seated && this.occupant?.uid === e.uid,
        night: f.night,
        reduced: f.reduced,
        t: this.t,
      });
    }
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (!visible) this.sfx.silence();
  }

  hush(away: boolean, quiet: boolean): void {
    this.sfx.setQuiet(away);
    this.music.setQuiet(quiet);
  }

  describe(): {
    uid: string;
    itemId: string;
    level: number;
    label: string | null;
    state: Record<string, unknown>;
  }[] {
    return [...this.entries.values()].map((e) => ({
      uid: e.uid,
      itemId: e.plan.cat.id,
      level: e.plan.level,
      label: e.beh.label(),
      state: e.beh.state(),
    }));
  }

  // For the checks: where a gadget's crosshair box is (world metres) and the floor under it.
  aimOf(uid: string): {
    x: number;
    z: number;
    y: number;
    top: number;
    yaw: number;
    hx: number;
    hz: number;
  } | null {
    const e = this.entries.get(uid);
    const world = this.world;
    if (!e || !world) return null;
    const a = e.beh.aim;
    const w = this.worldOf(e, a.x, a.z);
    return w
      ? {
          ...w,
          y: (e.away ?? e.plan).y + a.y0,
          top: (e.away ?? e.plan).y + a.y1,
          yaw: (e.away ?? e.plan).yaw + degToYaw(world.lot.yaw),
          hx: a.hx,
          hz: a.hz,
        }
      : null;
  }

  arrange(
    view: HomeView,
    wants: readonly ArrangeWant[],
    clearRooms: readonly string[] = [],
  ): ReturnType<typeof devArrange> {
    return devArrange(view, wants, clearRooms);
  }

  get sounds(): { name: string; at: number }[] {
    return this.sfx.played;
  }

  thumbnail(
    renderer: WebGLRenderer,
    defId: string,
    variant: string | null = null,
    size = 256,
  ): string | null {
    return renderThumbnail(renderer, defId, variant, size);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey, true);
    for (const e of this.entries.values()) {
      e.beh.dispose();
      e.holder.removeFromParent();
    }
    this.entries.clear();
    this.pads?.removeFromParent();
    this.pads = null;
    this.sfx.dispose();
    this.music.dispose();
    this.note.dispose();
    this.world = null;
    this.items = null;
  }
}
