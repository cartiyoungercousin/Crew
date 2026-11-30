// build mode (Crew House C8)

import { Group, Vector3 } from 'three';
import { levelsOf, roomsOf } from '@shared/home/blueprint';
import type { Rect } from '@shared/home/geometry';
import { degToYaw } from '@shared/home/geometry';
import type { HomeView, SaveLayoutResult } from '@shared/home/ipc';
import { layoutComfort } from '@shared/home/layoutComfort';
import type { HomeLayout, PlacedItem, PlacementContext } from '@shared/home/layout';
import { placementContextFor } from '@shared/home/migrate';
import { checkStackReachability, describeUnreachable } from '@shared/nav/multiFloor';
import { catalogLookup } from '../data/houseCatalog';
import { BuildCamera, type FloorBox } from '../camera/BuildCamera';
import type { HouseScene } from '../HouseScene';
import type { FurnitureLibrary } from '../world/FurnitureLibrary';
import type { HouseWorld } from '../world/HouseWorld';
import { levelY, roomFloorY } from '../world/plan';
import type { PresenceDirector } from '../agents/PresenceDirector';
import { BuildOverlay, COLOR_PAINT } from './BuildOverlay';
import { BuildStore, type BuildFloor, type BuildUiState, type PinMarker } from './BuildStore';
import { comfortMeter } from './comfortView';
import * as actions from './homeActions';
import {
  blockZones,
  ghostAt,
  itemAtPoint,
  itemCover,
  nextRotation,
  placementVerdict,
  roomAtPoint,
  roomsOnLevel,
} from './placer';
import { blockedMessage, describeSaveFailure, type SaveFailureContext } from './saveResult';
import { BuildSession } from './session';
import { nextStyle, restyleLabel, styleChoices } from './restyle';
import type { DrawerView } from './shop';

export interface BuildHost {
  readonly scene: HouseScene;
  readonly store: BuildStore;
  world(): HouseWorld | null;
  director(): PresenceDirector | null;
  furniture(): FurnitureLibrary | null;
  view(): HomeView | null;
  floors(): BuildFloor[];
  /** Show a floor in the cutaway (the controller owns the world's focus) */
  setFocus(level: number): void;
  /** Rebuild the whole house from a draft (paint changes the architecture), keeping the camera */
  rebuild(layout: HomeLayout): Promise<void>;
  agents(): { id: string; name: string; color: string }[];
  leave(result: { saved: boolean; revision?: number; changed: boolean }): void;
}

interface Carry {
  uid: string;
  itemId: string;
  variant: string | null;
  rot: number;
  mountY?: number;
  // Picked up from the drawer (true) or lifted off the floor by dragging (false).
  fromDrawer: boolean;
  origin: PlacedItem | null;
}

interface Drag {
  uid: string;
  startX: number;
  startY: number;
  moved: boolean;
  origin: PlacedItem;
  grabX: number;
  grabZ: number;
}

const PAN_KEYS: Record<string, [number, number]> = {
  a: [-1, 0],
  arrowleft: [-1, 0],
  d: [1, 0],
  arrowright: [1, 0],
  w: [0, 1],
  arrowup: [0, 1],
  s: [0, -1],
  arrowdown: [0, -1],
};

const _v = new Vector3();

export class BuildMode {
  readonly camera = new BuildCamera();
  readonly overlay = new BuildOverlay();
  session: BuildSession | null = null;

  private active = false;
  private level = 0;
  private ctx: PlacementContext | null = null;
  private carry: Carry | null = null;
  private drag: Drag | null = null;
  private selected: string | null = null;
  private panning: { x: number; y: number } | null = null;
  private pointer: { x: number; z: number; cx: number; cy: number } | null = null;
  private pressed = new Set<string>();
  private reachTimer = 0;
  private lastVersion = -1;
  private markerClock = 0;
  private pulseUids: string[] = [];
  private canvas: HTMLElement | null = null;
  private busy = false;
  private shown = true;
  private enteredAt = 0;

  constructor(private readonly host: BuildHost) {}

  private get store(): BuildStore {
    return this.host.store;
  }

  get isActive(): boolean {
    return this.active;
  }

  setVisible(visible: boolean): void {
    this.shown = visible;
    if (!visible) this.pressed.clear();
  }

  enter(level: number): boolean {
    const view = this.host.view();
    const world = this.host.world();
    if (!view || !world || !world.plan || this.active) return false;
    this.enteredAt = performance.now();
    this.session = new BuildSession(view);
    this.ctx = placementContextFor(view.blueprint, view.layout.expansions, catalogLookup);
    this.active = true;
    this.carry = null;
    this.drag = null;
    this.selected = null;
    this.pulseUids = [];
    this.lastVersion = -1;
    const scene = this.host.scene;
    this.camera.reducedMotion = scene.reducedMotion;
    scene.keepAttended = false;
    scene.setFirstPersonCap(false);
    scene.setCamera(this.camera);
    world.setWallMode('down');
    world.houseGroup.add(this.overlay.group);
    this.canvas = scene.renderer.domElement;
    this.attach();
    const floors = this.host.floors();
    this.store.set({
      ...this.base(),
      active: true,
      floors,
      drawerTab: 'owned',
      group: 'all',
      query: '',
      tool: 'place',
      stale: false,
      saved: view.comfort,
    });
    this.setLevel(floors.some((f) => f.level === level) ? level : 0, true);
    this.host.director()?.setPlayers([], null, null, false);
    this.store.notify('Build mode: pick something from the drawer, or drag what is already here.');
    scene.wake();
    return true;
  }

  private base(): Partial<BuildUiState> {
    return {
      carrying: null,
      selection: null,
      ghost: null,
      dirty: false,
      changes: 0,
      canUndo: false,
      canRedo: false,
      undoLabel: null,
      redoLabel: null,
      warnings: [],
      headline: null,
      saving: false,
      confirmLeave: false,
      confirmReset: null,
      pinPicker: null,
      markers: [],
      paint: null,
      room: null,
    };
  }

  private finish(saved: boolean, revision?: number): void {
    if (!this.active) return;
    const changed = this.session?.dirty ?? false;
    window.clearTimeout(this.reachTimer);
    this.detach();
    this.active = false;
    this.overlay.setGhostModel(null);
    this.overlay.setZones(null);
    this.overlay.setPulse([]);
    this.overlay.group.removeFromParent();
    this.session = null;
    this.ctx = null;
    this.carry = null;
    this.drag = null;
    this.pressed.clear();
    this.store.reset();
    this.host.scene.wake();
    this.host.leave({ saved, ...(revision !== undefined ? { revision } : {}), changed });
  }

  dispose(): void {
    window.clearTimeout(this.reachTimer);
    this.detach();
    this.overlay.dispose();
    this.active = false;
  }

  requestLeave(): void {
    if (!this.active || this.busy) return;
    if (this.session?.dirty) this.store.set({ confirmLeave: true });
    else this.finish(false);
  }

  // The answer to "leave without saving?": discard the draft, or keep building.
  answerLeave(discard: boolean): void {
    this.store.set({ confirmLeave: false });
    if (discard) this.finish(false);
  }

  setLevel(level: number, instant = false): void {
    const world = this.host.world();
    const view = this.host.view();
    const ctx = this.ctx;
    if (!world || !view || !ctx) return;
    this.carry = null;
    this.drag = null;
    this.selected = null;
    this.level = level;
    this.host.setFocus(level);
    world.setWallMode('down');
    const rooms = roomsOnLevel(ctx, level);
    const rects = rooms.map((r) => r.rect);
    this.overlay.setLevel(levelY(level), rects);
    this.overlay.setGhostModel(null);
    this.overlay.setZones(null);
    this.overlay.setHover(null);
    this.overlay.setSelect(null);
    // the camera lives in world metres and the plan in lot metres: the floor and the lot are
    // converted here, once
    const frame = world.worldRect(
      this.floorBox(
        rooms.map((r) => ({ kind: r.kind, rect: r.rect })),
        world,
      ),
    );
    this.camera.setPlane(levelY(level));
    this.camera.setBounds(world.worldRect({ minX: -4, maxX: 44, minZ: -6, maxZ: 54 }));
    this.camera.frame(frame, instant);
    this.store.set({
      level,
      carrying: null,
      selection: null,
      ghost: null,
      pinPicker: null,
      room: null,
      paint: this.store.getState().tool === 'paint' ? this.store.getState().paint : null,
    });
    this.refresh(true);
  }

  private floorBox(rooms: { kind: string; rect: Rect }[], world: HouseWorld): FloorBox {
    const indoor = rooms.filter((r) => !['yard', 'pool', 'terrace'].includes(r.kind));
    const use = indoor.length > 0 ? indoor : rooms;
    const rects = use.length > 0 ? use.map((r) => r.rect) : [world.houseBox(0)];
    return {
      minX: Math.min(...rects.map((r) => r.minX)),
      maxX: Math.max(...rects.map((r) => r.maxX)),
      minZ: Math.min(...rects.map((r) => r.minZ)),
      maxZ: Math.max(...rects.map((r) => r.maxZ)),
    };
  }

  stepFloor(dir: 1 | -1): void {
    const floors = this.store.getState().floors; // top first
    const i = floors.findIndex((f) => f.level === this.level);
    const next = floors[Math.min(floors.length - 1, Math.max(0, i - dir))];
    if (next && next.level !== this.level) this.setLevel(next.level);
  }

  private draftLayout(): HomeLayout {
    const view = this.host.view() as HomeView;
    return { ...view.layout, rooms: (this.session as BuildSession).rooms() };
  }

  private refresh(force = false): void {
    const session = this.session;
    const view = this.host.view();
    const world = this.host.world();
    if (!session || !view || !world) return;
    if (!force && session.version === this.lastVersion) return;
    this.lastVersion = session.version;
    const layout = this.draftLayout();
    // while one is being dragged, it is not drawn where it was (the ghost is the item now)
    const shown =
      this.carry && !this.carry.fromDrawer ? this.withoutItem(layout, this.carry.uid) : layout;
    world.setDraftLayout(shown);
    const comfort = layoutComfort(layout, view.blueprint, catalogLookup);
    const room = this.selected
      ? session.item(this.selected)?.roomId
      : this.store.getState().room?.id;
    this.store.set({
      dirty: session.dirty,
      changes: session.changeCount(),
      canUndo: session.canUndo,
      canRedo: session.canRedo,
      undoLabel: session.undoLabel,
      redoLabel: session.redoLabel,
      comfort: comfortMeter(comfort, room ?? null, view.comfort),
      selection: this.selectionInfo(),
      version: session.version,
    });
    this.updateOutlines();
    this.scheduleReach();
    this.host.scene.wake();
  }

  private withoutItem(layout: HomeLayout, uid: string): HomeLayout {
    const gone = new Set<string>([uid]);
    for (const room of layout.rooms)
      for (const it of room.items) if (it.on && gone.has(it.on)) gone.add(it.uid);
    return {
      ...layout,
      rooms: layout.rooms.map((r) => ({ ...r, items: r.items.filter((i) => !gone.has(i.uid)) })),
    };
  }

  private selectionInfo(): BuildUiState['selection'] {
    const session = this.session;
    const view = this.host.view();
    if (!session || !view || !this.selected) return null;
    const it = session.item(this.selected);
    const cat = it ? catalogLookup(it.itemId) : undefined;
    if (!it || !cat) return null;
    const agents = this.host.agents();
    return {
      uid: it.uid,
      itemId: it.itemId,
      name: cat.name,
      comfort: cat.comfort,
      workSeats: cat.workSpot?.seats ?? 0,
      pinned: Object.entries(view.pins)
        .filter(([, uid]) => uid === it.uid)
        .map(([agentId]) => ({
          agentId,
          name: agents.find((a) => a.id === agentId)?.name ?? 'An agent',
        })),
      thumbnail: cat.thumbnail,
      styles: styleChoices(cat),
      style: it.variant,
    };
  }

  private updateOutlines(): void {
    const session = this.session;
    const ctx = this.ctx;
    if (!session || !ctx) return;
    const sel = this.selected ? session.item(this.selected) : undefined;
    this.overlay.setSelect(
      sel && !(this.carry && !this.carry.fromDrawer)
        ? (itemCover(sel, catalogLookup(sel.itemId)) ?? null)
        : null,
    );
    const rects: Rect[] = [];
    for (const uid of this.pulseUids) {
      const it = session.item(uid);
      const r = it ? itemCover(it, catalogLookup(it.itemId)) : null;
      if (r) rects.push(r);
    }
    this.overlay.setPulse(rects);
  }

  private scheduleReach(): void {
    window.clearTimeout(this.reachTimer);
    this.reachTimer = window.setTimeout(() => this.checkReach(), 140);
  }

  private failureContext(): SaveFailureContext {
    const session = this.session;
    const view = this.host.view();
    const agents = this.host.agents();
    return {
      pins: view?.pins ?? {},
      agentName: (id) => agents.find((a) => a.id === id)?.name ?? null,
      itemName: (uid) => {
        const it = session?.item(uid);
        return it ? (catalogLookup(it.itemId)?.name ?? null) : null;
      },
      connectorKind: (id) => view?.blueprint.connectors.find((c) => c.id === id)?.kind ?? null,
    };
  }

  private reachProblems(): { message: string; blockers: string[] }[] | null {
    const view = this.host.view();
    if (!view || !this.session) return null;
    const result = checkStackReachability(
      view.blueprint,
      view.layout.expansions,
      this.draftLayout(),
      catalogLookup,
    );
    if (result.ok) return null;
    const ctx = this.failureContext();
    return result.unreachable.map((u) => ({
      message: blockedMessage(
        { kind: u.kind, ref: u.ref, level: u.level, message: describeUnreachable(u) },
        ctx,
      ),
      blockers: u.blockers,
    }));
  }

  private checkReach(): void {
    if (!this.active) return;
    const problems = this.reachProblems();
    const blockers = [...new Set((problems ?? []).flatMap((p) => p.blockers))];
    this.pulseUids = blockers;
    this.store.set({ warnings: problems ?? [] });
    this.updateOutlines();
    this.host.scene.wake();
  }

  private attach(): void {
    const el = this.canvas;
    if (!el) return;
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointercancel', this.onUp);
    el.addEventListener('pointerleave', this.onLeave);
    el.addEventListener('wheel', this.onWheel, { passive: false });
    el.addEventListener('contextmenu', this.onContext);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    el.style.cursor = 'default';
  }

  private detach(): void {
    const el = this.canvas;
    if (el) {
      el.removeEventListener('pointerdown', this.onDown);
      el.removeEventListener('pointermove', this.onMove);
      el.removeEventListener('pointerup', this.onUp);
      el.removeEventListener('pointercancel', this.onUp);
      el.removeEventListener('pointerleave', this.onLeave);
      el.removeEventListener('wheel', this.onWheel);
      el.removeEventListener('contextmenu', this.onContext);
      el.style.cursor = '';
    }
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.canvas = null;
  }

  private floorPoint(clientX: number, clientY: number): { x: number; z: number } | null {
    const el = this.canvas;
    const world = this.host.world();
    if (!el || !world) return null;
    const rect = el.getBoundingClientRect();
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
    const p = this.camera.unproject(nx, ny, levelY(this.level));
    return world.toLot(p.x, p.z);
  }

  private readonly onContext = (e: Event): void => {
    e.preventDefault();
  };

  private readonly onDown = (e: PointerEvent): void => {
    if (!this.active || this.busy || this.store.getState().confirmLeave) return;
    this.canvas?.setPointerCapture?.(e.pointerId);
    if (e.button === 1 || e.button === 2) {
      this.panning = { x: e.clientX, y: e.clientY };
      return;
    }
    if (e.button !== 0) return;
    const p = this.floorPoint(e.clientX, e.clientY);
    if (!p) return;
    this.pointer = { x: p.x, z: p.z, cx: e.clientX, cy: e.clientY };
    const tool = this.store.getState().tool;
    if (tool === 'paint') return void this.paintAt(p);
    if (tool === 'pin') return void this.pinAt(p, e);
    if (this.carry) return void this.putDown(e.shiftKey);
    const item = this.itemAt(p);
    if (item) {
      this.select(item.uid);
      this.drag = {
        uid: item.uid,
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        origin: item,
        grabX: item.x - p.x,
        grabZ: item.z - p.z,
      };
    } else {
      this.select(null);
      this.panning = { x: e.clientX, y: e.clientY };
    }
  };

  private readonly onMove = (e: PointerEvent): void => {
    if (!this.active) return;
    if (this.panning) {
      const el = this.canvas;
      if (el)
        this.camera.panPixels(
          e.clientX - this.panning.x,
          e.clientY - this.panning.y,
          el.clientHeight,
        );
      this.panning = { x: e.clientX, y: e.clientY };
      this.host.scene.wake();
      this.onCameraMoved();
      return;
    }
    const p = this.floorPoint(e.clientX, e.clientY);
    if (!p) return;
    this.pointer = { x: p.x, z: p.z, cx: e.clientX, cy: e.clientY };
    const drag = this.drag;
    if (drag) {
      if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 5) {
        drag.moved = true;
        this.beginDrag(drag);
      }
      if (drag.moved) this.updateGhost({ x: p.x + drag.grabX, z: p.z + drag.grabZ });
      return;
    }
    if (this.carry) {
      this.updateGhost(p);
      return;
    }
    this.hover(p);
  };

  private readonly onUp = (e: PointerEvent): void => {
    this.canvas?.releasePointerCapture?.(e.pointerId);
    if (this.panning) {
      this.panning = null;
      return;
    }
    const drag = this.drag;
    this.drag = null;
    if (drag?.moved) this.dropDrag();
  };

  private readonly onLeave = (): void => {
    if (!this.carry && !this.drag) {
      this.overlay.setHover(null);
      this.host.scene.wake();
    }
  };

  private readonly onWheel = (e: WheelEvent): void => {
    if (!this.active) return;
    e.preventDefault();
    const el = this.canvas;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    this.camera.zoom(e.deltaY > 0 ? 1.15 : 1 / 1.15, nx, ny);
    this.host.scene.wake();
    this.onCameraMoved();
  };

  private onCameraMoved(): void {
    this.updateMarkers();
  }

  private onBlur = (): void => {
    this.pressed.clear();
    this.panning = null;
  };

  private typing(e: KeyboardEvent): boolean {
    const t = e.target as HTMLElement | null;
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.active || !this.shown || e.timeStamp <= this.enteredAt || this.typing(e)) return;
    const k = e.key.toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    // a dialog (leave, reset, buy) is open: it has the keys
    if (this.store.getState().modal || this.store.getState().confirmLeave) return;
    if (mod && !e.altKey) {
      if (k === 'z') this.undo(e.shiftKey ? 'redo' : 'undo');
      else if (k === 'y') this.undo('redo');
      else return;
      e.preventDefault();
      return;
    }
    if (e.altKey) return;
    if (k in PAN_KEYS && !this.busy) {
      this.pressed.add(k);
      this.host.scene.wake();
      e.preventDefault();
      return;
    }
    switch (k) {
      case 'escape':
        this.escape();
        break;
      case 'b':
        if (!e.repeat) this.requestLeave();
        break;
      case 'r':
        this.rotate(e.shiftKey);
        break;
      case 'c':
        this.restyle(e.shiftKey ? -1 : 1);
        break;
      case 'delete':
      case 'backspace':
        this.removeSelected();
        break;
      case 'pageup':
        this.stepFloor(1);
        break;
      case 'pagedown':
        this.stepFloor(-1);
        break;
      case 'enter':
        if (!e.repeat) void this.done();
        break;
      case '+':
      case '=':
        this.camera.zoom(0.85);
        this.host.scene.wake();
        break;
      case '-':
      case '_':
        this.camera.zoom(1.18);
        this.host.scene.wake();
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.pressed.delete(e.key.toLowerCase());
  };

  private escape(): void {
    const state = this.store.getState();
    if (this.carry) return this.cancelCarry();
    if (state.pinPicker) return void this.store.set({ pinPicker: null });
    if (state.confirmReset) return void this.store.set({ confirmReset: null });
    if (state.tool !== 'place') return this.setTool('place');
    if (this.selected) return this.select(null);
    this.requestLeave();
  }

  setTool(tool: BuildUiState['tool']): void {
    if (!this.active) return;
    this.carry = null;
    this.drag = null;
    this.overlay.setGhostModel(null);
    this.overlay.setZones(null);
    this.overlay.setHover(null);
    this.store.set({
      tool,
      carrying: null,
      ghost: null,
      pinPicker: null,
      paint: tool === 'paint' ? this.store.getState().paint : null,
      drawerTab: tool === 'paint' ? 'owned' : this.store.getState().drawerTab,
      group:
        tool === 'paint'
          ? 'paint'
          : this.store.getState().group === 'paint'
            ? 'all'
            : this.store.getState().group,
    });
    this.updateMarkers();
    this.refresh(true);
  }

  pickFromDrawer(itemId: string, uid: string | null): void {
    const session = this.session;
    const cat = catalogLookup(itemId);
    if (!session || !cat || !this.active) return;
    if (cat.category === 'wall' || cat.category === 'floor') {
      this.carry = null;
      this.overlay.setGhostModel(null);
      this.store.set({ tool: 'paint', paint: itemId, carrying: null, ghost: null });
      this.store.notify(
        `Click a room to paint its ${cat.category === 'wall' ? 'walls' : 'floor'} with ${cat.name}.`,
      );
      return;
    }
    const ref = uid ? session.ownedRef(uid) : session.inventory().find((i) => i.itemId === itemId);
    if (!ref) return;
    this.select(null);
    this.carry = {
      uid: ref.uid,
      itemId: ref.itemId,
      variant: ref.variant,
      rot: 0,
      fromDrawer: true,
      origin: null,
    };
    this.store.set({
      tool: 'place',
      carrying: { itemId, name: cat.name },
      paint: null,
      pinPicker: null,
    });
    this.showGhostModel(cat.id, ref.variant);
    this.overlay.setZones(this.ctx ? blockZones(this.ctx, this.level) : null);
    if (this.pointer) this.updateGhost({ x: this.pointer.x, z: this.pointer.z });
    this.host.scene.wake();
  }

  private showGhostModel(itemId: string, variant: string | null): void {
    const cat = catalogLookup(itemId);
    const lib = this.host.furniture();
    const made = cat && lib ? lib.make(cat, variant) : null;
    this.overlay.setGhostModel(made ? made.group : null);
  }

  cancelCarry(): void {
    const carry = this.carry;
    this.carry = null;
    this.drag = null;
    this.overlay.setGhostModel(null);
    this.overlay.setZones(null);
    this.store.set({ carrying: null, ghost: null });
    if (carry && !carry.fromDrawer) this.refresh(true);
    this.host.scene.wake();
  }

  private itemAt(p: { x: number; z: number }): PlacedItem | null {
    const session = this.session;
    const ctx = this.ctx;
    if (!session || !ctx) return null;
    return itemAtPoint(p, this.level, session.items(), ctx);
  }

  private hover(p: { x: number; z: number }): void {
    const ctx = this.ctx;
    const session = this.session;
    if (!ctx || !session) return;
    const tool = this.store.getState().tool;
    if (tool === 'paint') {
      const room = roomAtPoint(ctx, this.level, p);
      this.overlay.setHover(room ? room.rect : null, COLOR_PAINT, 0.16);
      this.store.set({ room: room ? { id: room.id, name: room.name } : null });
      this.updateRoomComfort(room?.id ?? null);
    } else {
      const item = this.itemAt(p);
      const rect = item ? itemCover(item, catalogLookup(item.itemId)) : null;
      this.overlay.setHover(
        tool === 'pin' && item && !catalogLookup(item.itemId)?.workSpot ? null : rect,
      );
      const room = roomAtPoint(ctx, this.level, p);
      this.store.set({ room: room ? { id: room.id, name: room.name } : null });
      this.updateRoomComfort(
        this.selected ? (session.item(this.selected)?.roomId ?? null) : (room?.id ?? null),
      );
    }
    if (this.canvas) this.canvas.style.cursor = this.itemAt(p) ? 'pointer' : 'default';
    this.host.scene.wake();
  }

  private updateRoomComfort(roomId: string | null): void {
    const view = this.host.view();
    const session = this.session;
    if (!view || !session) return;
    const report = layoutComfort(this.draftLayout(), view.blueprint, catalogLookup);
    this.store.set({ comfort: comfortMeter(report, roomId, view.comfort) });
  }

  private select(uid: string | null): void {
    this.selected = uid;
    this.store.set({ selection: this.selectionInfo(), pinPicker: null });
    this.updateOutlines();
    const it = uid ? this.session?.item(uid) : undefined;
    if (it) this.updateRoomComfort(it.roomId);
    this.host.scene.wake();
  }

  private beginDrag(drag: Drag): void {
    const cat = catalogLookup(drag.origin.itemId);
    if (!cat) return;
    this.carry = {
      uid: drag.uid,
      itemId: drag.origin.itemId,
      variant: drag.origin.variant,
      rot: drag.origin.rot,
      ...(drag.origin.mountY !== undefined ? { mountY: drag.origin.mountY } : {}),
      fromDrawer: false,
      origin: drag.origin,
    };
    this.showGhostModel(cat.id, drag.origin.variant);
    this.overlay.setZones(this.ctx ? blockZones(this.ctx, this.level) : null);
    this.store.set({ carrying: { itemId: cat.id, name: cat.name } });
    this.refresh(true);
  }

  private ghostFor(
    carry: Carry,
    at: { x: number; z: number },
  ): { item: PlacedItem; verdict: ReturnType<typeof placementVerdict> } | null {
    const session = this.session;
    const ctx = this.ctx;
    const cat = catalogLookup(carry.itemId);
    if (!session || !ctx || !cat) return null;
    const others = session.items().filter((i) => i.uid !== carry.uid);
    const item = ghostAt(
      {
        cat,
        uid: carry.uid,
        variant: carry.variant,
        rot: carry.rot,
        at,
        level: this.level,
        ...(carry.mountY !== undefined ? { mountY: carry.mountY } : {}),
      },
      others,
      ctx,
    );
    return { item, verdict: placementVerdict(item, others, ctx) };
  }

  private updateGhost(at: { x: number; z: number }): void {
    const carry = this.carry;
    const world = this.host.world();
    const ctx = this.ctx;
    if (!carry || !world || !ctx) return;
    const g = this.ghostFor(carry, at);
    if (!g) return;
    const cat = catalogLookup(g.item.itemId);
    const room = ctx.rooms.find((r) => r.id === g.item.roomId);
    let y = room ? roomFloorY(room, this.level) : levelY(this.level);
    if (cat?.placeOn === 'wall') y += g.item.mountY ?? 1.2;
    if (cat?.placeOn === 'surface' && g.item.on) {
      const host = world.plan?.items.find((p) => p.item.uid === g.item.on);
      if (host) y = host.y + host.cat.height;
    }
    this.overlay.moveGhost(
      g.item.x,
      y,
      g.item.z,
      degToYaw(g.item.rot),
      cat ? itemCover(g.item, cat) : null,
      g.verdict.ok,
    );
    this.store.set({ ghost: { ok: g.verdict.ok, reason: g.verdict.reason } });
    this.host.scene.wake();
  }

  /** Click with something in hand: put it down if the ghost is green */
  private putDown(keepGoing: boolean): void {
    const carry = this.carry;
    const session = this.session;
    const p = this.pointer;
    if (!carry || !session || !p) return;
    const g = this.ghostFor(carry, { x: p.x, z: p.z });
    if (!g) return;
    if (!g.verdict.ok) {
      this.store.notify(`${g.verdict.reason ?? "It doesn't fit there"}.`, 'warn');
      this.overlay.setPulse(
        g.verdict.blockedBy
          .map((uid) => session.item(uid))
          .flatMap((it) => (it ? [itemCover(it, catalogLookup(it.itemId))] : []))
          .filter((r): r is Rect => r !== null),
      );
      window.setTimeout(() => this.updateOutlines(), 900);
      return;
    }
    const name = catalogLookup(carry.itemId)?.name ?? 'item';
    session.place(
      g.item,
      carry.fromDrawer ? `Placed the ${name.toLowerCase()}` : `Moved the ${name.toLowerCase()}`,
    );
    this.finishCarry(g.item.uid, carry, keepGoing);
  }

  private dropDrag(): void {
    const carry = this.carry;
    const p = this.pointer;
    const drag = this.drag;
    this.drag = null;
    if (!carry || !p) return;
    const grab = drag ? { x: drag.grabX, z: drag.grabZ } : { x: 0, z: 0 };
    const g = this.ghostFor(carry, { x: p.x + grab.x, z: p.z + grab.z });
    const session = this.session;
    if (!g || !session) return this.cancelCarry();
    if (g.verdict.ok) {
      const name = catalogLookup(carry.itemId)?.name ?? 'item';
      session.place(g.item, `Moved the ${name.toLowerCase()}`);
      this.finishCarry(g.item.uid, carry, false);
    } else {
      // back where it came from, and say why
      this.store.notify(`${g.verdict.reason ?? "It doesn't fit there"}, so it went back.`, 'warn');
      this.cancelCarry();
    }
  }

  private finishCarry(uid: string, carry: Carry, keepGoing: boolean): void {
    const session = this.session;
    this.overlay.setZones(null);
    this.overlay.hideGhost();
    // shift keeps the next one of the same kind in hand
    const next =
      keepGoing && carry.fromDrawer
        ? session?.inventory().find((i) => i.itemId === carry.itemId)
        : undefined;
    if (next && session) {
      this.carry = { ...carry, uid: next.uid, variant: next.variant };
      this.showGhostModel(next.itemId, next.variant);
      this.overlay.setZones(this.ctx ? blockZones(this.ctx, this.level) : null);
    } else {
      this.carry = null;
      this.overlay.setGhostModel(null);
      this.store.set({ carrying: null, ghost: null });
      this.selected = uid;
    }
    this.refresh(true);
    this.host.scene.wake();
  }

  restyle(dir: 1 | -1): void {
    const it = this.selected ? this.session?.item(this.selected) : undefined;
    if (!it) return;
    this.setStyle(nextStyle(catalogLookup(it.itemId), it.variant, dir));
  }

  setStyle(variant: string | null): void {
    const session = this.session;
    const it = this.selected ? session?.item(this.selected) : undefined;
    const cat = it ? catalogLookup(it.itemId) : undefined;
    if (!session || !it || !cat || it.variant === variant) return;
    const choice = styleChoices(cat).find((c) => c.id === variant);
    if (!choice) return;
    if (session.place({ ...it, variant }, restyleLabel(cat.name, choice))) this.refresh();
  }

  rotate(fine: boolean): void {
    const session = this.session;
    const ctx = this.ctx;
    if (!session || !ctx) return;
    if (this.carry) {
      this.carry.rot = nextRotation(this.carry.rot, fine);
      const p = this.pointer;
      if (p) {
        const grab = this.drag ? { x: this.drag.grabX, z: this.drag.grabZ } : { x: 0, z: 0 };
        this.updateGhost({ x: p.x + grab.x, z: p.z + grab.z });
      }
      return;
    }
    const it = this.selected ? session.item(this.selected) : undefined;
    const cat = it ? catalogLookup(it.itemId) : undefined;
    if (!it || !cat || cat.placeOn === 'wall') return;
    const others = session.items().filter((i) => i.uid !== it.uid);
    const turned = ghostAt(
      {
        cat,
        uid: it.uid,
        variant: it.variant,
        rot: nextRotation(it.rot, fine),
        at: { x: it.x, z: it.z },
        level: this.level,
      },
      others,
      ctx,
    );
    const keepHost = it.on ? { ...turned, on: it.on, roomId: it.roomId, x: it.x, z: it.z } : turned;
    const verdict = placementVerdict(keepHost, others, ctx);
    if (!verdict.ok) {
      this.store.notify(
        `It cannot turn here: ${verdict.reason?.toLowerCase() ?? 'something is in the way'}.`,
        'warn',
      );
      return;
    }
    session.place(keepHost, `Turned the ${cat.name.toLowerCase()}`);
    this.refresh();
  }

  removeSelected(): void {
    const session = this.session;
    if (!session || !this.selected) return;
    const it = session.item(this.selected);
    const name = it ? (catalogLookup(it.itemId)?.name ?? 'item') : 'item';
    if (session.remove(this.selected, `Put the ${name.toLowerCase()} away`)) {
      this.store.notify(`The ${name.toLowerCase()} is back in your inventory.`);
      this.selected = null;
      this.store.set({ selection: null });
      this.refresh();
    }
  }

  undo(which: 'undo' | 'redo'): void {
    const session = this.session;
    if (!session) return;
    const gesture = which === 'undo' ? session.undo() : session.redo();
    if (!gesture) return;
    this.store.notify(`${which === 'undo' ? 'Undid' : 'Redid'}: ${gesture.label}.`);
    if (this.selected && !session.item(this.selected)) this.selected = null;
    this.carry = null;
    this.overlay.setGhostModel(null);
    this.overlay.setZones(null);
    this.store.set({ carrying: null, ghost: null });
    this.refresh();
    this.repaintIfNeeded(gesture.edits.some((e) => e.kind === 'paint'));
  }

  private paintAt(p: { x: number; z: number }): void {
    const session = this.session;
    const ctx = this.ctx;
    const paintId = this.store.getState().paint;
    const cat = paintId ? catalogLookup(paintId) : undefined;
    if (!session || !ctx) return;
    if (!cat || !paintId) {
      this.store.notify('Pick a paint in the drawer first.', 'warn');
      return;
    }
    const room = roomAtPoint(ctx, this.level, p);
    if (!room) return;
    const key = cat.category === 'wall' ? 'wallMat' : 'floorMat';
    const what = cat.category === 'wall' ? 'walls' : 'floor';
    if (session.paint(room.id, key, paintId, `Painted the ${room.name.toLowerCase()} ${what}`)) {
      this.store.notify(`${room.name}: ${what} ${cat.name.toLowerCase()}.`);
      this.refresh();
      this.repaintIfNeeded(true);
    }
  }

  private repaintIfNeeded(paint: boolean): void {
    if (!paint || !this.session) return;
    void this.host.rebuild(this.draftLayout()).then(() => {
      if (!this.active) return;
      this.overlay.setLevel(
        levelY(this.level),
        this.ctx ? roomsOnLevel(this.ctx, this.level).map((r) => r.rect) : [],
      );
      this.refresh(true);
    });
  }

  async resetRoom(roomId: string): Promise<void> {
    this.store.set({ confirmReset: null });
    const result = await actions.resetRoom(roomId);
    this.store.notify(
      result.ok
        ? 'The room is back to how it came. Your things are in the inventory.'
        : result.error,
      result.ok ? 'info' : 'error',
    );
  }

  askReset(): void {
    const room = this.store.getState().room;
    if (room) this.store.set({ confirmReset: { roomId: room.id, name: room.name } });
  }

  private pinAt(p: { x: number; z: number }, e: PointerEvent): void {
    const item = this.itemAt(p);
    const cat = item ? catalogLookup(item.itemId) : undefined;
    if (!item || !cat?.workSpot) {
      this.store.set({ pinPicker: null });
      this.store.notify('Click a desk or table to choose who works there.');
      return;
    }
    this.select(item.uid);
    this.store.set({ pinPicker: { uid: item.uid, name: cat.name, x: e.clientX, y: e.clientY } });
  }

  async pin(agentId: string, uid: string | null): Promise<void> {
    const result = await actions.pinWorkSpot(agentId, uid);
    const name = this.host.agents().find((a) => a.id === agentId)?.name ?? 'The agent';
    if (!result.ok) this.store.notify(result.error, 'warn');
    else
      this.store.notify(
        uid ? `${name} will work there.` : `${name} is no longer pinned to a spot.`,
      );
    this.store.set({ pinPicker: null });
    this.updateMarkers(true);
  }

  private updateMarkers(force = false): void {
    const session = this.session;
    const view = this.host.view();
    const world = this.host.world();
    const state = this.store.getState();
    if (!session || !view || !world || (state.tool !== 'pin' && !force)) {
      if (state.markers.length > 0) this.store.set({ markers: [] });
      return;
    }
    const agents = this.host.agents();
    const markers: PinMarker[] = [];
    for (const it of session.items()) {
      const cat = catalogLookup(it.itemId);
      if (!cat?.workSpot || !this.ctx) continue;
      if (this.ctx.rooms.find((r) => r.id === it.roomId) === undefined) continue;
      const room = this.ctx.rooms.find((r) => r.id === it.roomId);
      if (!room || roomsOnLevel(this.ctx, this.level).every((r) => r.id !== room.id)) continue;
      const w = world.toWorld(it.x, it.z);
      _v.set(w.x, levelY(this.level) + (cat.height || 0.8), w.z);
      const out = { x: 0, y: 0, visible: false };
      this.host.scene.project(_v, out);
      if (!out.visible) continue;
      markers.push({
        uid: it.uid,
        x: Math.round(out.x),
        y: Math.round(out.y),
        seats: cat.workSpot.seats,
        agents: Object.entries(view.pins)
          .filter(([, uid]) => uid === it.uid)
          .map(([agentId]) => {
            const a = agents.find((x) => x.id === agentId);
            return {
              agentId,
              initial: (a?.name ?? '?').slice(0, 1).toUpperCase(),
              color: a?.color ?? '#999999',
              name: a?.name ?? 'An agent',
            };
          }),
      });
    }
    this.store.set({ markers });
  }

  async done(): Promise<void> {
    const session = this.session;
    if (!session || this.busy) return;
    if (!session.dirty) return this.finish(false);
    // The draft is checked here first (the same rules main uses)
    const problems = this.reachProblems();
    if (problems) {
      this.pulseUids = [...new Set(problems.flatMap((p) => p.blockers))];
      this.store.set({
        warnings: problems,
        headline:
          problems.length > 1
            ? 'Some places would be cut off. Move the highlighted pieces and try again.'
            : 'A place would be cut off. Move the highlighted pieces and try again.',
      });
      this.updateOutlines();
      this.host.scene.wake();
      return;
    }
    this.busy = true;
    this.store.set({ saving: true, headline: null });
    const result = await actions.saveLayout(session.saveInput());
    this.busy = false;
    this.store.set({ saving: false });
    if (result.ok) {
      this.store.notify('Saved.');
      this.finish(true, result.revision);
      return;
    }
    this.showFailure(result);
  }

  private showFailure(result: Extract<SaveLayoutResult, { ok: false }>): void {
    const failure = describeSaveFailure(result, this.failureContext());
    this.pulseUids = failure.pulse;
    this.store.set({
      headline: failure.headline,
      warnings: failure.notes,
      stale: failure.kind === 'stale' || this.store.getState().stale,
    });
    this.updateOutlines();
    this.host.scene.wake();
  }

  // A new HomeView arrived (a purchase, a pin, another window)
  onHomeChanged(view: HomeView): void {
    const session = this.session;
    if (!session || !this.active) return;
    const stale = session.sync(view);
    this.store.set({ stale: stale || this.store.getState().stale, saved: view.comfort });
    this.updateMarkers();
    this.store.set({ selection: this.selectionInfo() });
    this.lastVersion = -1;
    this.refresh(true);
  }

  drawerView(): DrawerView | null {
    const session = this.session;
    const view = this.host.view();
    if (!session || !view) return null;
    return {
      tier: view.tier,
      blueprint: view.blueprint,
      wallet: view.wallet,
      layout: this.draftLayout(),
      inventory: session.inventory(),
    };
  }

  update(dt: number): void {
    if (!this.active) return;
    if (this.pressed.size > 0) {
      let right = 0;
      let up = 0;
      for (const k of this.pressed) {
        const v = PAN_KEYS[k];
        if (v) {
          right += v[0];
          up += v[1];
        }
      }
      if (right !== 0 || up !== 0) {
        this.camera.panKeys(right, up, dt);
        this.host.scene.wake();
        this.onCameraMoved();
      }
    }
    if (this.overlay.update(dt, this.host.scene.reducedMotion)) this.host.scene.wake();
    if (this.store.getState().tool === 'pin') {
      this.markerClock += dt;
      if (this.markerClock > 0.15) {
        this.markerClock = 0;
        this.updateMarkers();
      }
    }
  }

  screenPoint(x: number, z: number): { x: number; y: number } | null {
    const world = this.host.world();
    const el = this.canvas;
    if (!world || !el) return null;
    const w = world.toWorld(x, z);
    _v.set(w.x, levelY(this.level), w.z);
    const out = { x: 0, y: 0, visible: false };
    this.host.scene.project(_v, out);
    const rect = el.getBoundingClientRect();
    return { x: rect.left + out.x, y: rect.top + out.y };
  }

  levelName(): string {
    const view = this.host.view();
    if (!view) return '';
    const levels = levelsOf(view.blueprint);
    return levels.includes(this.level)
      ? this.level < 0
        ? `Basement ${-this.level}`
        : this.level === 0
          ? 'Ground floor'
          : `Floor ${this.level}`
      : '';
  }

  /** For the HUD: the rooms of the level (a pick list for resetting one) */
  roomName(roomId: string): string {
    const view = this.host.view();
    return view
      ? (roomsOf(view.blueprint, view.layout.expansions).find((r) => r.id === roomId)?.name ??
          roomId)
      : roomId;
  }

  get currentLevel(): number {
    return this.level;
  }
}

export type { Group };
