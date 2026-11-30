import { BoxGeometry, Group, Mesh, Vector3, type MeshToonMaterial, type Object3D } from 'three';
import { DESK_TOP_Y } from './deskLayout';
import { FolderProp } from '../character/folder';
import { toonMaterial } from './style/toon';

/** Where the tray sits on the desk, in the desk's template frame (desk centre is 0.55, 2.2) */
export const TRAY_LOCAL = { x: 0.3, z: 2.8 } as const;
const TRAY_SIZE = { w: 0.27, d: 0.35, h: 0.022 };
const FOLDER_SCALE = 0.82;
const STACK_STEP = 0.021;
const MAX_VISIBLE = 5;
const LEAVE_SECONDS = 0.7;

interface TrayItem {
  id: string;
  folder: FolderProp;
  /** null while it sits in the tray, else how the folder is leaving */
  leaving: { how: 'started' | 'cancelled'; t: number } | null;
}

const _world = new Vector3();
const _projected = { x: 0, y: 0, visible: true };

export class DeskTray {
  readonly group = new Group();
  private readonly items: TrayItem[] = [];
  private readonly badge: HTMLDivElement;
  private readonly geometries: BoxGeometry[] = [];
  private readonly materials: MeshToonMaterial[] = [];
  private lastX = Number.NaN;
  private lastY = Number.NaN;
  private shown = false;
  private countText = '';
  /** Messages the user queued for this agent (the message queue): shown in the same badge, no folder */
  private queued = 0;
  private waitingLevel = 0;

  constructor(desk: Object3D, labelLayer: HTMLElement, accent: string) {
    this.group.name = 'DeskTray';
    this.group.position.set(TRAY_LOCAL.x, DESK_TOP_Y, TRAY_LOCAL.z);
    const dark = toonMaterial('#B7A99A', { unique: true });
    const rim = toonMaterial('#C9BBA9', { unique: true });
    this.materials.push(dark, rim);
    const base = new BoxGeometry(TRAY_SIZE.w, TRAY_SIZE.h * 0.5, TRAY_SIZE.d);
    const long = new BoxGeometry(0.012, TRAY_SIZE.h, TRAY_SIZE.d);
    const short = new BoxGeometry(TRAY_SIZE.w, TRAY_SIZE.h, 0.012);
    this.geometries.push(base, long, short);
    const add = (geometry: BoxGeometry, material: MeshToonMaterial, x: number, z: number) => {
      const mesh = new Mesh(geometry, material);
      mesh.position.set(x, TRAY_SIZE.h / 2, z);
      this.group.add(mesh);
    };
    add(base, dark, 0, 0);
    add(long, rim, -TRAY_SIZE.w / 2, 0);
    add(long, rim, TRAY_SIZE.w / 2, 0);
    add(short, rim, 0, -TRAY_SIZE.d / 2);
    add(short, rim, 0, TRAY_SIZE.d / 2);
    desk.add(this.group);

    this.badge = document.createElement('div');
    this.badge.className = 'tray-badge';
    this.badge.style.setProperty('--accent', accent);
    this.badge.style.display = 'none';
    labelLayer.appendChild(this.badge);
  }

  setAccent(accent: string): void {
    this.badge.style.setProperty('--accent', accent);
  }

  // how many folders are waiting (the badge number).
  get count(): number {
    return this.items.filter((i) => i.leaving === null).length;
  }

  ids(): string[] {
    return this.items.filter((i) => i.leaving === null).map((i) => i.id);
  }

  has(id: string): boolean {
    return this.items.some((i) => i.id === id && i.leaving === null);
  }

  add(id: string, color: string, title: string): void {
    if (this.has(id)) return;
    const folder = new FolderProp(color, title);
    folder.setScale(FOLDER_SCALE);
    this.group.add(folder.group);
    this.items.push({ id, folder, leaving: null });
    this.layout();
  }

  get animating(): boolean {
    return this.items.some((item) => item.leaving !== null);
  }

  /** The folder leaves: lifted out (its turn started) or just gone (cancelled) */
  remove(id: string, how: 'started' | 'cancelled'): void {
    const item = this.items.find((i) => i.id === id && i.leaving === null);
    if (!item) return;
    item.leaving = { how, t: 0 };
    this.layout();
  }

  // World position where the next folder lands (the top of the stack).
  landing(out: Vector3): Vector3 {
    this.group.updateWorldMatrix(true, false);
    const level = Math.min(this.count, MAX_VISIBLE);
    out.set(0, TRAY_SIZE.h + level * STACK_STEP, 0);
    return this.group.localToWorld(out);
  }

  private layout(): void {
    let level = 0;
    for (const item of this.items) {
      if (item.leaving) continue;
      const visible = level < MAX_VISIBLE;
      item.folder.group.visible = visible;
      item.folder.group.position.set(
        ((level * 7) % 5) * 0.004 - 0.008,
        TRAY_SIZE.h + level * STACK_STEP,
        ((level * 5) % 3) * 0.004 - 0.004,
      );
      item.folder.group.rotation.y = ((level * 37) % 11) * 0.025 - 0.12;
      level++;
    }
    this.waitingLevel = level;
    this.refreshBadge();
  }

  setQueued(count: number): void {
    const next = Math.max(0, Math.floor(count));
    if (next === this.queued) return;
    this.queued = next;
    this.refreshBadge();
  }

  private refreshBadge(): void {
    const level = this.waitingLevel;
    const text = `${level}|${this.queued}`;
    if (text === this.countText) return;
    this.countText = text;
    const parts: string[] = [];
    if (this.queued > 0) parts.push(`${this.queued} queued`);
    if (level > 0) parts.push(`${level} waiting`);
    this.badge.textContent = parts.join(' · ');
    const titles: string[] = [];
    if (this.queued > 0)
      titles.push(`${this.queued} message${this.queued === 1 ? '' : 's'} queued for this agent`);
    if (level > 0) titles.push(`${level} handoff${level === 1 ? '' : 's'} queued on this desk`);
    this.badge.title = titles.join(', ');
    this.badge.dataset.count = String(level + this.queued);
  }

  update(
    dt: number,
    project: (world: Vector3, out: { x: number; y: number; visible: boolean }) => void,
  ): void {
    let removed = false;
    for (const item of this.items) {
      const leaving = item.leaving;
      if (!leaving) continue;
      leaving.t += dt / (leaving.how === 'started' ? LEAVE_SECONDS : 0.3);
      const k = Math.min(1, leaving.t);
      if (leaving.how === 'started') {
        item.folder.group.position.y += dt * 0.55;
        item.folder.group.rotation.y += dt * 2.5;
        item.folder.setScale(FOLDER_SCALE * (1 - k * 0.6));
        item.folder.setOpacity(1 - k);
      } else {
        item.folder.setScale(FOLDER_SCALE * (1 - k));
      }
      if (k >= 1) removed = true;
    }
    if (removed) {
      for (let i = this.items.length - 1; i >= 0; i--) {
        const item = this.items[i];
        if (item && item.leaving && item.leaving.t >= 1) {
          item.folder.dispose();
          this.items.splice(i, 1);
        }
      }
    }

    const show = this.count > 0 || this.queued > 0;
    if (show !== this.shown) {
      this.shown = show;
      this.badge.style.display = show ? '' : 'none';
    }
    if (!show) return;
    this.group.getWorldPosition(_world);
    _world.y += 0.42;
    project(_world, _projected);
    this.badge.style.visibility = _projected.visible ? 'visible' : 'hidden';
    if (
      Number.isNaN(this.lastX) ||
      Math.abs(_projected.x - this.lastX) > 0.4 ||
      Math.abs(_projected.y - this.lastY) > 0.4
    ) {
      this.lastX = _projected.x;
      this.lastY = _projected.y;
      this.badge.style.transform = `translate3d(${_projected.x.toFixed(1)}px, ${_projected.y.toFixed(1)}px, 0) translate(-50%, -100%)`;
    }
  }

  dispose(): void {
    for (const item of this.items) item.folder.dispose();
    this.items.length = 0;
    this.group.removeFromParent();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.badge.remove();
  }
}
