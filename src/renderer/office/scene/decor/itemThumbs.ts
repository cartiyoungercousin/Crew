// Thumbnails of the shop's pieces, drawn from the REAL models

import {
  AmbientLight,
  Box3,
  BoxGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  OrthographicCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import { itemOf, type OfficeItem } from '@shared/roomStyle/shop';
import { LIGHTING_PRESETS } from '../../../shared/theme/sceneTokens';
import type { DecorSpot } from '../decorSlots';
import type { EnvironmentKit } from '../environment';
import { CAMERA_DIRECTION } from '../homeView';
import { toonMaterial } from '../style/toon';
import { buildItem } from './decorItems';

// Side of a picture in pixels (shown at about half this, so it is crisp on a dense screen).
export const THUMB_SIZE = 168;
const IDLE_DISPOSE_MS = 6000;

function lone(item: OfficeItem): DecorSpot {
  const kind = item.kinds[0] ?? 'floor';
  return {
    id: 'thumb',
    kind,
    label: '',
    minLevel: 1,
    x: 0,
    z: 0,
    // a wall piece hangs by its middle
    y: kind === 'wall' ? item.height / 2 : 0,
    yaw: 0,
    wall: kind === 'wall' ? 'z0' : undefined,
    rect: null,
    bounds: { w: 9, d: 9, h: 9 },
    support: null,
    focus: null,
  };
}

export class ItemThumbs {
  private readonly cache = new Map<string, string>();
  private readonly failed = new Set<string>();
  private readonly queue: { key: string; item: string; variant: string | null }[] = [];
  private readonly listeners = new Set<() => void>();
  private renderer: WebGLRenderer | null = null;
  private scene: Scene | null = null;
  private frame = 0;
  private disposeTimer: ReturnType<typeof setTimeout> | null = null;
  private version = 0;

  constructor(private readonly getKit: () => EnvironmentKit | null) {}

  private static key(item: string, variant: string | null): string {
    return `${item}|${variant ?? ''}`;
  }

  get(item: string, variant: string | null): string | null {
    const key = ItemThumbs.key(item, variant);
    const hit = this.cache.get(key);
    if (hit) return hit;
    if (!this.failed.has(key) && !this.queue.some((q) => q.key === key)) {
      this.queue.push({ key, item, variant });
      this.pump();
    }
    return null;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getVersion = (): number => this.version;

  private pump(): void {
    if (this.frame !== 0 || this.queue.length === 0) return;
    if (this.disposeTimer !== null) clearTimeout(this.disposeTimer);
    this.disposeTimer = null;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const next = this.queue.shift();
      if (next) this.make(next.key, next.item, next.variant);
      if (this.queue.length > 0) this.pump();
      else this.disposeTimer = setTimeout(() => this.release(), IDLE_DISPOSE_MS);
    });
  }

  private ensure(): { renderer: WebGLRenderer; scene: Scene } | null {
    if (this.renderer && this.scene) return { renderer: this.renderer, scene: this.scene };
    try {
      const renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      renderer.setPixelRatio(1);
      renderer.setSize(THUMB_SIZE, THUMB_SIZE, false);
      renderer.setClearColor(0x000000, 0);
      const scene = new Scene();
      const p = LIGHTING_PRESETS.day;
      const key = new DirectionalLight(p.keyColor, p.keyIntensity);
      key.position.set(...p.keyOffset);
      scene.add(key, new HemisphereLight(p.hemiSky, p.hemiGround, p.hemiIntensity), new AmbientLight('#FFFFFF', 0.05));
      this.renderer = renderer;
      this.scene = scene;
      return { renderer, scene };
    } catch {
      return null;
    }
  }

  private make(key: string, itemId: string, variant: string | null): void {
    const item = itemOf(itemId);
    const stage = this.ensure();
    if (!item || !stage) {
      this.failed.add(key);
      return;
    }
    const built = buildItem(this.getKit(), item, variant, lone(item), { cast: false });
    if (!built) {
      // a house model whose kit has not arrived yet: try again later, never block the queue on it
      if (item.model && !this.getKit()) {
        window.setTimeout(() => {
          this.queue.push({ key, item: itemId, variant });
          this.pump();
        }, 800);
      } else this.failed.add(key);
      return;
    }
    const { renderer, scene } = stage;
    const stand = new Group();
    stand.add(built.group);
    built.animate?.(0, 'still');
    // the surface it stands on: a floor tile, or a bit of wall (a picture or a lamp needs one
    // behind it to read)
    const size = item.size ?? { w: 0.5, d: 0.5 };
    if (item.kinds[0] === 'wall') {
      const slab = new Mesh(new BoxGeometry(size.w + 0.24, item.height + 0.24, 0.06), toonMaterial('#EAD7B7'));
      slab.position.set(0, item.height / 2, -0.03);
      stand.add(slab);
    } else {
      // (the tile is a little bigger than the piece, so a duck on a desk fills its picture as a
      // sofa does)
      const w = Math.max(size.w, 0.16) + 0.16;
      const d = Math.max(size.d, 0.16) + 0.16;
      const tile = new Mesh(new BoxGeometry(w, 0.04, d), toonMaterial('#E3BE94'));
      tile.position.y = -0.02;
      stand.add(tile);
    }
    scene.add(stand);
    const box = new Box3().setFromObject(stand);
    const centre = box.getCenter(new Vector3());
    const radius = Math.max(0.2, box.getSize(new Vector3()).length() / 2);
    const camera = new OrthographicCamera(-radius, radius, radius, -radius, 0.1, 100);
    camera.position.copy(centre).addScaledVector(CAMERA_DIRECTION, 30);
    camera.lookAt(centre);
    camera.zoom = 1.05;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    this.cache.set(key, renderer.domElement.toDataURL('image/png'));
    scene.remove(stand);
    stand.traverse((o) => {
      const m = o as Mesh;
      // (the geometry of the tile is ours
      if (m.isMesh && (m.geometry instanceof BoxGeometry || m.name === 'merged')) m.geometry.dispose();
    });
    this.version++;
    for (const l of [...this.listeners]) l();
  }

  private release(): void {
    this.disposeTimer = null;
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
    this.renderer = null;
    this.scene = null;
  }

  dispose(): void {
    if (this.frame !== 0) cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (this.disposeTimer !== null) clearTimeout(this.disposeTimer);
    this.release();
    this.queue.length = 0;
    this.listeners.clear();
  }
}
