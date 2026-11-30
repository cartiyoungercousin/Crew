// The useful pieces at run time (Crew House gadgets)

import { Group, Mesh, type Object3D, type WebGLRenderer } from 'three';
import { EXTRA_BY_ID, gadgetOf } from '@shared/home/catalogExtras';
import { roomsOf, type Blueprint } from '@shared/home/blueprint';
import { degToYaw, rotateY, type Rect } from '@shared/home/geometry';
import { itemFootprint } from '@shared/home/layout';
import { itemCover } from '../build/placer';
import type { BoardRow } from '../board/boardRows';
import type { Shape } from '../player/interactions';
import type { HouseWorld } from '../world/HouseWorld';
import type { PlanItem } from '../world/plan';
import { renderThumbnail } from '../world/catalog/thumbnail';
import { makeBehavior, type Behavior, type GadgetEnv } from './behaviors';
import { GadgetMusic } from './gadgetMusic';
import { GadgetNote } from './GadgetNote';
import { GadgetSfx } from './gadgetSfx';
import { lampKindOf, lampLights, type LampLight } from './catalogLamps';
import { lampBehavior, type LampBehavior } from './lampFx';
import { buildDrivewayPads } from './DrivewayPads';
import { devArrange, type ArrangeWant } from './devArrange';
import type { HomeView } from '@shared/home/ipc';

export interface GadgetTarget {
  id: string;
  label: string;
  shape: Shape;
  // The crosshair's preference in a near tie (interactions.ts pickTarget).
  priority: number;
}

// Where the player goes after E (world metres): the house's own settle (sit, lie, stand at a
// station).
export interface GadgetSettle {
  x: number;
  // The floor under the spot.
  y: number;
  z: number;
  facing: number;
  pose: 'sit' | 'lie' | 'stand';
  surface: number;
}

export interface GadgetPort {
  targets(level: number, feet: { x: number; z: number }): GadgetTarget[];
  use(id: string): GadgetSettle | null;
  seatedPrompt(): { key: string; text: string } | null;
  litLamps(opts?: { level?: number; outside?: boolean }): LampLight[];
}

export interface GadgetDeps {
  /** The element the house draws in (the cards and the telescope view go over it) */
  container(): HTMLElement | null;
  rows(): readonly BoardRow[];
  night(): number;
  setHour(hour: number | null): void;
  reduced(): boolean;
}

export interface GadgetFrame {
  /** the walking player (world metres, feet), or null in the overview */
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
  lamp?: LampBehavior;
}

const SEATED = new Set(['sit', 'lie', 'station']);
const LIVE_RANGE = 26;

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
    since: number;
    settled: boolean;
  } | null = null;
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
        // (a spot the starter already paved with driveway pads, like the Grand Estate's, keeps its
        // own paving)
        const paved = (items ?? []).flatMap((q) =>
          q.cat.id === 'driveway' ? [itemCover(q.item, q.cat)].filter((r): r is Rect => !!r) : [],
        );
        this.pads = buildDrivewayPads(this.blueprint, paved);
        root.add(this.pads);
      }
    }
    const wanted = new Map<string, PlanItem>();
    for (const p of items ?? [])
      if (gadgetOf(p.cat.id) || lampKindOf(p.cat)) wanted.set(p.item.uid, p);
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
    }
    for (const p of wanted.values()) this.add(p);
  }

  private add(p: PlanItem): void {
    const kind = gadgetOf(p.cat.id);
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

  /** Hang a gadget's live parts at its item, under the level it stands on */
  private mount(e: Entry): void {
    const root = this.world?.levelRoot(e.plan.level);
    e.holder.position.set(e.plan.x, e.plan.y, e.plan.z);
    e.holder.rotation.y = e.plan.yaw;
    if (root && e.holder.parent !== root) root.add(e.holder);
  }

  private toLot(uid: string, x: number, z: number): { x: number; z: number } {
    const p = this.entries.get(uid)?.plan;
    if (!p) return { x, z };
    const o = rotateY(x, z, p.yaw);
    return { x: p.x + o.x, z: p.z + o.z };
  }

  private fromLot(uid: string, x: number, z: number): { x: number; z: number } {
    const p = this.entries.get(uid)?.plan;
    if (!p) return { x, z };
    return rotateY(x - p.x, z - p.z, -p.yaw);
  }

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
      if (e.plan.level !== level) continue;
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
          yaw: e.plan.yaw + lotYaw,
          y0: e.plan.y + a.y0,
          y1: e.plan.y + a.y1,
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
    const w = this.worldOf(e, s.x, s.z);
    if (!w) return null;
    this.occupant = { uid, at: w, since: this.t, settled: false };
    const base = e.plan.cat.placeOn === 'wall' ? e.plan.y - (e.plan.item.mountY ?? 1.2) : e.plan.y;
    return {
      x: w.x,
      y: base,
      z: w.z,
      facing: e.plan.yaw + s.yaw + degToYaw(world.lot.yaw),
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
      const near = Math.hypot(pl.x - o.at.x, pl.z - o.at.z) < 0.7;
      const seated = SEATED.has(pl.mode) && near;
      this.seated = seated;
      if (seated) o.settled = true;
      else if (o.settled || this.t - o.since > 3) {
        if (o.settled) this.entries.get(o.uid)?.beh.leave?.();
        this.occupant = null;
      }
    } else if (o && !pl) {
      if (o.settled) this.entries.get(o.uid)?.beh.leave?.();
      this.occupant = null;
    }
    for (const e of this.entries.values()) {
      const w = pl ? this.worldOf(e) : null;
      const dist =
        pl && w && pl.level === e.plan.level ? Math.hypot(w.x - pl.x, w.z - pl.z) : Infinity;
      // the live parts are drawn near the walking player (and always in the overview)
      e.holder.visible = !pl || dist < LIVE_RANGE || !!e.lamp;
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
    if (!visible) {
      this.sfx.silence();
      this.music.setDistanceGain(0);
    }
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
          y: e.plan.y + a.y0,
          top: e.plan.y + a.y1,
          yaw: e.plan.yaw + degToYaw(world.lot.yaw),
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

  // DEV / pipeline: a shop thumbnail of a procedural piece (world/catalog/thumbnail.ts), as a WebP
  // data URL.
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
