import {
  DirectionalLight,
  Group,
  HemisphereLight,
  OrthographicCamera,
  Quaternion,
  Scene,
  WebGLRenderer,
  type Texture,
} from 'three';
import { makeBlobShadowTexture } from '../../office/scene/textures';
import type { Buddy, Prop } from '../sim/Buddy';
import type { Simulation } from '../sim/Simulation';
import { BuddyView } from './BuddyView';
import { FxLayer } from './fx';
import { RIG_H, attachTransform, createPropObject, type PropObject } from './props';
import {
  clampRect,
  configureCamera,
  cropCamera,
  hitBody,
  inflate,
  mergeRects,
  overlaps,
  rectH,
  rectW,
  type PxRect,
} from './projection';

export interface StageOptions {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  // 1 by default (the performance budget); the gallery may ask for more.
  pixelRatio?: number;
  antialias?: boolean;
  clearColor?: number;
  onContextLost?: () => void;
}

interface PropEntry {
  obj: PropObject;
  root: Group;
  parentKey: string;
  rect: PxRect;
}

// held props that stay upright and face the screen whatever the mini's pose or yaw.
const UPRIGHT: ReadonlySet<string> = new Set(['flag', 'gear', 'speech', 'thought']);

const PROP_REACH = 1.7;

export class BuddyStage {
  readonly scene = new Scene();
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, 1, 5000);
  readonly renderer: WebGLRenderer;
  private readonly shadowTexture: Texture;
  private readonly fx = new FxLayer();
  private readonly q = new Quaternion();
  private readonly views = new Map<string, BuddyView>();
  private readonly props = new Map<number, PropEntry>();
  private width: number;
  private height: number;
  private prevRects: PxRect[] = [];
  private fullRedraw = true;
  lastStats = { regions: 0, pixels: 0, ms: 0 };
  skipped = 0;
  private dirty = true;
  private lastViewCount = 0;

  constructor(options: StageOptions) {
    this.width = options.width;
    this.height = options.height;
    this.renderer = new WebGLRenderer({
      canvas: options.canvas,
      alpha: true,
      premultipliedAlpha: true,
      antialias: options.antialias ?? true,
      powerPreference: 'low-power',
      preserveDrawingBuffer: true,
    });
    this.renderer.setClearColor(0x000000, 0); // fully transparent: the desktop shows through
    // only the developer gallery asks for an opaque page; desk mode never passes a clear colour.
    if (options.clearColor !== undefined) this.renderer.setClearColor(options.clearColor, 1);
    this.renderer.setPixelRatio(options.pixelRatio ?? 1);
    this.renderer.setSize(this.width, this.height, false);
    this.renderer.autoClear = true;
    options.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      options.onContextLost?.();
    });
    this.scene.add(new HemisphereLight(0xfff1dc, 0xe9c9a4, 1.9));
    const sun = new DirectionalLight(0xfff3dc, 1.3);
    sun.position.set(this.width * 0.3, this.height + 600, 900);
    sun.target.position.set(this.width / 2, 0, 0);
    this.scene.add(sun, sun.target);
    this.shadowTexture = makeBlobShadowTexture();
    this.scene.add(this.fx.group);
    configureCamera(this.camera, this.width, this.height);
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  resize(width: number, height: number): void {
    this.width = Math.max(100, Math.round(width));
    this.height = Math.max(100, Math.round(height));
    this.renderer.setSize(this.width, this.height, false);
    configureCamera(this.camera, this.width, this.height);
    this.fullRedraw = true;
  }

  invalidate(): void {
    this.fullRedraw = true;
  }

  viewOf(id: string): BuddyView | undefined {
    return this.views.get(id);
  }

  get viewCount(): number {
    return this.views.size;
  }

  // Bring the views, props and particles in line with the simulation (and step each mini's
  // animation).
  sync(sim: Simulation, dt: number, cursor: { x: number; y: number } | null): void {
    const world = sim.world;
    let changed = false;
    for (const b of sim.order) {
      let v = this.views.get(b.id);
      if (!v) {
        v = new BuddyView(b, this.scene, this.shadowTexture);
        this.views.set(b.id, v);
        changed = true;
      }
      v.update(dt, world, this.height, sim.reducedMotion, cursor);
      if (v.changed) changed = true;
    }
    for (const [id, v] of this.views) {
      if (!sim.buddies.has(id)) {
        v.dispose();
        this.views.delete(id);
      }
    }
    this.syncProps(sim);
    this.fx.update(sim.fx, this.height);
    // props are animated by their own clock and particles always move: only a calm crew can skip
    // frames.
    this.dirty =
      changed || this.props.size > 0 || sim.fx.length > 0 || this.views.size !== this.lastViewCount;
    this.lastViewCount = this.views.size;
  }

  private syncProps(sim: Simulation): void {
    const seen = new Set<number>();
    const unit = sim.world.unit;
    for (const p of sim.props) {
      seen.add(p.id);
      let e = this.props.get(p.id);
      if (!e) {
        const obj = createPropObject(p.kind);
        e = { obj, root: obj.group, parentKey: '', rect: { left: 0, top: 0, right: 0, bottom: 0 } };
        this.props.set(p.id, e);
      }
      this.placeProp(e, p, unit, sim);
      e.obj.update(p, sim.dt);
    }
    for (const [id, e] of this.props) {
      if (!seen.has(id)) {
        e.obj.dispose();
        this.props.delete(id);
      }
    }
  }

  private placeProp(e: PropEntry, p: Prop, unit: number, sim: Simulation): void {
    const owner = p.owner ? this.views.get(p.owner) : undefined;
    const anchor = owner && p.slot ? owner.mini.attachPoint?.(p.slot) : null;
    const grow = Math.max(0.001, p.scale * Math.min(1, p.alpha + 0.001));
    if (anchor && owner && p.slot) {
      const key = `${owner.id}:${p.slot}`;
      if (e.parentKey !== key) {
        anchor.add(e.root);
        e.parentKey = key;
        const t = attachTransform(p.kind, p.slot);
        e.root.position.set(t.x, t.y, t.z);
        e.root.rotation.set(t.rx, t.ry, t.rz);
      }
      const t = attachTransform(p.kind, p.slot);
      e.root.scale.setScalar(t.s * grow);
      e.root.visible = true;
      if (UPRIGHT.has(p.kind)) {
        // Held but not tied to the hand's orientation: a flag stays upright and faces the camera
        // however the arm turns.
        anchor.getWorldQuaternion(this.q).invert();
        e.root.quaternion.copy(this.q);
      }
      // Held props are inside the user's rectangle (inflated a little for the longer ones)
      e.rect = inflate(owner.rect, p.kind === 'rod' ? 20 : 4);
      return;
    }
    if (e.parentKey !== 'scene') {
      this.scene.add(e.root);
      e.parentKey = 'scene';
      e.root.position.set(0, 0, 0);
      e.root.rotation.set(0, 0, 0);
    }
    const s = (unit / RIG_H) * grow;
    e.root.position.set(p.x, this.height - p.y, 24);
    e.root.rotation.set(0, 0, -p.rot);
    e.root.scale.set(s * p.flip, s, s);
    e.root.visible = true;
    const reach = unit * PROP_REACH * Math.max(1, p.scale);
    e.rect = {
      left: p.x - reach,
      right: p.x + reach,
      top: p.y - reach,
      bottom: p.y + unit * 0.4,
    };
    void sim;
  }

  hitTest(x: number, y: number, accept?: (id: string, buddy: Buddy) => boolean): string | null {
    const circles = [...this.views.values()]
      .filter((v) => v.buddy.pop > 0.5 && !v.buddy.helper && (accept?.(v.id, v.buddy) ?? true))
      .sort((a, b) => a.buddy.y - b.buddy.y)
      .map((v) => ({ id: v.id, hit: v.hit }));
    return hitBody(circles, x, y, 3);
  }

  render(sim: Simulation): number {
    if (!this.dirty && !this.fullRedraw) {
      this.skipped++;
      this.lastStats = { regions: 0, pixels: 0, ms: 0 };
      return 0;
    }
    const start = performance.now();
    const cur: PxRect[] = [];
    for (const v of this.views.values()) cur.push(inflate(v.rect, 6));
    for (const e of this.props.values()) cur.push(inflate(e.rect, 4));
    for (const f of sim.fx) {
      const r = f.size * 1.6 + 4;
      cur.push({ left: f.x - r, right: f.x + r, top: f.y - r, bottom: f.y + r });
    }
    let regions: PxRect[];
    if (this.fullRedraw) {
      regions = [{ left: 0, top: 0, right: this.width, bottom: this.height }];
      this.fullRedraw = false;
    } else {
      regions = mergeRects([...this.prevRects, ...cur], 6, 4).map((r) =>
        clampRect(r, this.width, this.height),
      );
    }
    this.prevRects = cur;
    let pixels = 0;
    const r = this.renderer;
    r.setScissorTest(true);
    for (const rect of regions) {
      const w = rectW(rect);
      const h = rectH(rect);
      if (w <= 0 || h <= 0) continue;
      cropCamera(this.camera, rect, this.width, this.height);
      r.setViewport(rect.left, this.height - rect.bottom, w, h);
      r.setScissor(rect.left, this.height - rect.bottom, w, h);
      // A VRM's skinned meshes are never frustum-culled (their bounds are unreliable)
      const hidden: BuddyView[] = [];
      for (const v of this.views.values()) {
        if (v.pivot.visible && !overlaps(inflate(v.rect, 8), rect)) {
          v.pivot.visible = false;
          hidden.push(v);
        }
      }
      r.render(this.scene, this.camera);
      for (const v of hidden) v.pivot.visible = true;
      pixels += w * h;
    }
    r.setScissorTest(false);
    this.lastStats = { regions: regions.length, pixels, ms: performance.now() - start };
    return regions.length;
  }

  dispose(): void {
    for (const v of this.views.values()) v.dispose();
    this.views.clear();
    for (const e of this.props.values()) e.obj.dispose();
    this.props.clear();
    this.fx.dispose();
    this.shadowTexture.dispose();
    this.renderer.dispose();
  }
}

export type { Buddy };
