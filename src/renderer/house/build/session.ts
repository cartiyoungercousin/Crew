import { degToYaw, rotateY, snap } from '@shared/home/geometry';
import type { HomeView, InventoryItem, SaveLayoutInput } from '@shared/home/ipc';
import type { PlacedItem, RoomLayout } from '@shared/home/layout';
import {
  checkRoomName,
  sameRoomNames,
  type RoomNameEdits,
  type RoomNames,
} from '@shared/home/roomNames';
import { nextRotation } from './placer';

export type OwnedRef = InventoryItem;

export type MatKey = 'floorMat' | 'wallMat';

export type Edit =
  | { kind: 'item'; uid: string; before: PlacedItem | null; after: PlacedItem | null }
  | { kind: 'paint'; roomId: string; key: MatKey; before: string | null; after: string | null }
  | { kind: 'name'; roomId: string; before: string | null; after: string | null };

export interface Gesture {
  label: string;
  edits: Edit[];
}

export const UNDO_LIMIT = 200;

type Mats = { floorMat: string | null; wallMat: string | null };

function clone<T extends PlacedItem>(item: T): T {
  return { ...item };
}

function sameItem(a: PlacedItem | null, b: PlacedItem | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.uid === b.uid &&
    a.itemId === b.itemId &&
    a.roomId === b.roomId &&
    a.x === b.x &&
    a.z === b.z &&
    a.rot === b.rot &&
    a.variant === b.variant &&
    (a.mountY ?? null) === (b.mountY ?? null) &&
    (a.on ?? null) === (b.on ?? null)
  );
}

export function carriedWith(
  dep: PlacedItem,
  hostBefore: PlacedItem,
  hostAfter: PlacedItem,
): PlacedItem {
  const dRot = hostAfter.rot - hostBefore.rot;
  const rel = rotateY(dep.x - hostBefore.x, dep.z - hostBefore.z, degToYaw(dRot));
  return {
    ...dep,
    roomId: hostAfter.roomId,
    x: snap(hostAfter.x + rel.x),
    z: snap(hostAfter.z + rel.z),
    rot: (((dep.rot + dRot) % 360) + 360) % 360,
  };
}

export class BuildSession {
  baseRevision: number;
  // changes on every edit, undo and redo: the scene and the UI redraw when it moves.
  version = 0;

  private readonly roomOrder: string[];
  private base = new Map<string, PlacedItem>();
  private baseMats = new Map<string, Mats>();
  private placed = new Map<string, PlacedItem>();
  private mats = new Map<string, Mats>();
  private owned = new Map<string, OwnedRef>();
  private baseNames: RoomNames = {};
  private names: RoomNames = {};
  private undoStack: Gesture[] = [];
  private redoStack: Gesture[] = [];

  constructor(view: Pick<HomeView, 'layout' | 'inventory'>) {
    this.baseRevision = view.layout.revision;
    this.roomOrder = view.layout.rooms.map((r) => r.roomId);
    for (const [roomId, name] of Object.entries(view.layout.roomNames ?? {})) {
      if (!this.roomOrder.includes(roomId)) continue;
      this.baseNames[roomId] = name;
      this.names[roomId] = name;
    }
    for (const room of view.layout.rooms) {
      this.baseMats.set(room.roomId, { floorMat: room.floorMat, wallMat: room.wallMat });
      this.mats.set(room.roomId, { floorMat: room.floorMat, wallMat: room.wallMat });
      for (const it of room.items) {
        this.base.set(it.uid, clone(it));
        this.placed.set(it.uid, clone(it));
        this.owned.set(it.uid, { uid: it.uid, itemId: it.itemId, variant: it.variant });
      }
    }
    for (const inv of view.inventory) this.owned.set(inv.uid, { ...inv });
  }

  items(): PlacedItem[] {
    return [...this.placed.values()];
  }

  item(uid: string): PlacedItem | undefined {
    return this.placed.get(uid);
  }

  isPlaced(uid: string): boolean {
    return this.placed.has(uid);
  }

  ownedRef(uid: string): OwnedRef | undefined {
    return this.owned.get(uid);
  }

  adopt(ref: OwnedRef): boolean {
    if (this.owned.has(ref.uid)) return false;
    this.owned.set(ref.uid, { ...ref });
    this.version++;
    return true;
  }

  inventory(): OwnedRef[] {
    return [...this.owned.values()]
      .filter((o) => !this.placed.has(o.uid))
      .sort((a, b) =>
        a.itemId === b.itemId ? a.uid.localeCompare(b.uid) : a.itemId.localeCompare(b.itemId),
      );
  }

  // The draft as rooms, in the blueprint's order (what Comfort, the plan and the reachability check
  // read)
  rooms(): RoomLayout[] {
    return this.roomOrder.map((roomId) => ({
      roomId,
      floorMat: this.mats.get(roomId)?.floorMat ?? null,
      wallMat: this.mats.get(roomId)?.wallMat ?? null,
      items: [...this.placed.values()].filter((i) => i.roomId === roomId),
    }));
  }

  matOf(roomId: string, key: MatKey): string | null {
    return this.mats.get(roomId)?.[key] ?? null;
  }

  nameOf(roomId: string): string | null {
    return Object.hasOwn(this.names, roomId) ? (this.names[roomId] ?? null) : null;
  }

  roomNames(): RoomNames {
    return { ...this.names };
  }

  // The renames since the saved house (room id -> new name, or null for back to the blueprint
  // name).
  nameEdits(): RoomNameEdits {
    const out: RoomNameEdits = {};
    for (const id of new Set([...Object.keys(this.names), ...Object.keys(this.baseNames)])) {
      const now = this.names[id] ?? null;
      if (now !== (this.baseNames[id] ?? null)) out[id] = now;
    }
    return out;
  }

  get dirty(): boolean {
    if (this.placed.size !== this.base.size) return true;
    for (const [uid, it] of this.placed) if (!sameItem(it, this.base.get(uid) ?? null)) return true;
    for (const [roomId, m] of this.mats) {
      const b = this.baseMats.get(roomId);
      if (m.floorMat !== (b?.floorMat ?? null) || m.wallMat !== (b?.wallMat ?? null)) return true;
    }
    return !sameRoomNames(this.names, this.baseNames);
  }

  /** How many things differ from the saved house (items moved, put away or placed, paints changed) */
  changeCount(): number {
    let n = 0;
    const uids = new Set([...this.placed.keys(), ...this.base.keys()]);
    for (const uid of uids)
      if (!sameItem(this.placed.get(uid) ?? null, this.base.get(uid) ?? null)) n++;
    for (const [roomId, m] of this.mats) {
      const b = this.baseMats.get(roomId);
      if (m.floorMat !== (b?.floorMat ?? null)) n++;
      if (m.wallMat !== (b?.wallMat ?? null)) n++;
    }
    return n + Object.keys(this.nameEdits()).length;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoLabel(): string | null {
    return this.undoStack[this.undoStack.length - 1]?.label ?? null;
  }

  get redoLabel(): string | null {
    return this.redoStack[this.redoStack.length - 1]?.label ?? null;
  }

  place(next: PlacedItem, label?: string): boolean {
    const owned = this.owned.get(next.uid);
    if (!owned || owned.itemId !== next.itemId) return false;
    const before = this.placed.get(next.uid) ?? null;
    if (sameItem(before, next)) return false;
    const edits: Edit[] = [{ kind: 'item', uid: next.uid, before, after: clone(next) }];
    if (before) {
      for (const dep of this.dependents(next.uid)) {
        const moved = carriedWith(dep, before, next);
        if (!sameItem(dep, moved))
          edits.push({ kind: 'item', uid: dep.uid, before: dep, after: moved });
      }
    }
    this.commit({ label: label ?? (before ? 'Moved an item' : 'Placed an item'), edits });
    return true;
  }

  rotate(uid: string, fine: boolean): boolean {
    const it = this.placed.get(uid);
    if (!it) return false;
    return this.place({ ...it, rot: nextRotation(it.rot, fine) }, 'Turned an item');
  }

  remove(uid: string, label?: string): boolean {
    const it = this.placed.get(uid);
    if (!it) return false;
    const edits: Edit[] = [{ kind: 'item', uid, before: it, after: null }];
    const stack = [uid];
    const seen = new Set(stack);
    while (stack.length > 0) {
      const host = stack.pop() as string;
      for (const dep of this.dependents(host)) {
        if (seen.has(dep.uid)) continue;
        seen.add(dep.uid);
        stack.push(dep.uid);
        edits.push({ kind: 'item', uid: dep.uid, before: dep, after: null });
      }
    }
    this.commit({ label: label ?? 'Put an item away', edits });
    return true;
  }

  paint(roomId: string, key: MatKey, mat: string | null, label?: string): boolean {
    const current = this.mats.get(roomId);
    if (!current || current[key] === mat) return false;
    this.commit({
      label: label ?? (key === 'floorMat' ? 'Painted a floor' : 'Painted walls'),
      edits: [{ kind: 'paint', roomId, key, before: current[key], after: mat }],
    });
    return true;
  }

  rename(roomId: string, name: string | null, defaultName: string, label?: string): boolean {
    if (!this.roomOrder.includes(roomId)) return false;
    const checked = checkRoomName(name ?? '', defaultName);
    if (!checked.ok) return false;
    const before = this.nameOf(roomId);
    if (before === checked.name) return false;
    this.commit({
      label:
        label ??
        (checked.name === null
          ? `Put back the name ${defaultName}`
          : `Renamed a room to ${checked.name}`),
      edits: [{ kind: 'name', roomId, before, after: checked.name }],
    });
    return true;
  }

  private dependents(uid: string): PlacedItem[] {
    return [...this.placed.values()].filter((i) => i.on === uid);
  }

  private commit(gesture: Gesture): void {
    this.applyForward(gesture);
    this.undoStack.push(gesture);
    if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift();
    this.redoStack = [];
    this.version++;
  }

  private applyForward(g: Gesture): void {
    for (const e of g.edits) this.apply(e, 'after');
  }

  private apply(e: Edit, side: 'before' | 'after'): void {
    if (e.kind === 'item') {
      const value = e[side];
      if (value === null) this.placed.delete(e.uid);
      else this.placed.set(e.uid, clone(value));
    } else if (e.kind === 'name') {
      const value = e[side];
      if (value === null) delete this.names[e.roomId];
      else this.names[e.roomId] = value;
    } else {
      const m = this.mats.get(e.roomId);
      if (m) m[e.key] = e[side];
    }
  }

  undo(): Gesture | null {
    const g = this.undoStack.pop();
    if (!g) return null;
    for (const e of [...g.edits].reverse()) this.apply(e, 'before');
    this.redoStack.push(g);
    this.version++;
    return g;
  }

  redo(): Gesture | null {
    const g = this.redoStack.pop();
    if (!g) return null;
    this.applyForward(g);
    this.undoStack.push(g);
    this.version++;
    return g;
  }

  changedRooms(): RoomLayout[] {
    return this.rooms().filter((room) => {
      const b = this.baseMats.get(room.roomId);
      if (room.floorMat !== (b?.floorMat ?? null) || room.wallMat !== (b?.wallMat ?? null))
        return true;
      const saved = [...this.base.values()].filter((i) => i.roomId === room.roomId);
      if (saved.length !== room.items.length) return true;
      return room.items.some((i) => !sameItem(i, this.base.get(i.uid) ?? null));
    });
  }

  saveInput(): SaveLayoutInput {
    const roomNames = this.nameEdits();
    return {
      revision: this.baseRevision,
      rooms: this.changedRooms(),
      ...(Object.keys(roomNames).length > 0 ? { roomNames } : {}),
    };
  }

  sync(view: Pick<HomeView, 'layout' | 'inventory'>): boolean {
    const now = new Map<string, OwnedRef>();
    for (const room of view.layout.rooms)
      for (const it of room.items)
        now.set(it.uid, { uid: it.uid, itemId: it.itemId, variant: it.variant });
    for (const inv of view.inventory) now.set(inv.uid, { ...inv });
    let changed = false;
    for (const [uid, ref] of now) {
      if (!this.owned.has(uid)) {
        this.owned.set(uid, ref);
        changed = true;
      }
    }
    if (changed) this.version++;
    return view.layout.revision !== this.baseRevision;
  }
}
